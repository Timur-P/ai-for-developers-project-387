import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Algorithm, hashSync } from '@node-rs/argon2'
import type { FastifyInstance } from 'fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'

const origin = 'http://localhost:5173'
const password = 'correct horse battery staple'

let app: FastifyInstance | undefined
let testDirectory: string

beforeEach(async () => {
  testDirectory = await mkdtemp(path.join(tmpdir(), 'call-calendar-'))
})

afterEach(async () => {
  await app?.close()
  app = undefined
  await rm(testDirectory, { recursive: true, force: true })
})

async function createApp() {
  app = await buildApp({
    databasePath: path.join(testDirectory, 'calendar.sqlite'),
    logger: false,
    owner: {
      login: 'owner',
      passwordHash: hashSync(password, { algorithm: Algorithm.Argon2id }),
      csrfSecret: 'test-csrf-secret-with-at-least-256-bits',
      allowedOrigins: [origin],
    },
  })
  return app
}

async function authenticatedOwner() {
  const app = await createApp()
  const login = await app.inject({
    method: 'POST',
    url: '/api/owner/session',
    headers: { origin },
    payload: { login: 'owner', password },
  })
  const cookie = (login.headers['set-cookie'] as string).split(';', 1)[0]
  return {
    app,
    cookie,
    csrfToken: login.json().csrfToken as string,
  }
}

describe('GET /api/owner/availability', () => {
  it('возвращает начальную зону UTC и пустое расписание владельцу', async () => {
    const { app, cookie } = await authenticatedOwner()

    const response = await app.inject({
      method: 'GET',
      url: '/api/owner/availability',
      headers: { cookie },
    })

    expect(response.statusCode).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.json()).toEqual({
      timeZone: 'UTC',
      weeklyWorkingHours: [],
      unavailabilityPeriods: [],
    })
  })
})

describe('PUT /api/owner/availability', () => {
  it('атомарно сохраняет полную конфигурацию и возвращает серверные ID', async () => {
    const { app, cookie, csrfToken } = await authenticatedOwner()
    const payload = {
      timeZone: 'Europe/Moscow',
      weeklyWorkingHours: [
        { weekday: 2, startMinute: 540, endMinute: 600 },
        { weekday: 1, startMinute: 0, endMinute: 720 },
        { weekday: 2, startMinute: 600, endMinute: 660 },
        { weekday: 1, startMinute: 780, endMinute: 1440 },
      ],
      unavailabilityPeriods: [],
    }

    const response = await app.inject({
      method: 'PUT',
      url: '/api/owner/availability',
      headers: { cookie, origin, 'x-csrf-token': csrfToken },
      payload,
    })

    expect(response.statusCode).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.json()).toEqual({
      timeZone: 'Europe/Moscow',
      weeklyWorkingHours: [
        {
          id: expect.stringMatching(
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
          ),
          weekday: 1,
          startMinute: 0,
          endMinute: 720,
        },
        {
          id: expect.stringMatching(
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
          ),
          weekday: 1,
          startMinute: 780,
          endMinute: 1440,
        },
        {
          id: expect.stringMatching(
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
          ),
          weekday: 2,
          startMinute: 540,
          endMinute: 600,
        },
        {
          id: expect.stringMatching(
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
          ),
          weekday: 2,
          startMinute: 600,
          endMinute: 660,
        },
      ],
      unavailabilityPeriods: [],
    })

    const reread = await app.inject({
      method: 'GET',
      url: '/api/owner/availability',
      headers: { cookie },
    })
    expect(reread.json()).toEqual(response.json())
  })

  it.each([
    {
      name: 'нулевую длительность',
      intervals: [{ weekday: 1, startMinute: 600, endMinute: 600 }],
      field: 'weeklyWorkingHours.0.endMinute',
    },
    {
      name: 'обратные границы',
      intervals: [{ weekday: 1, startMinute: 601, endMinute: 600 }],
      field: 'weeklyWorkingHours.0.endMinute',
    },
    {
      name: 'одинаковые интервалы',
      intervals: [
        { weekday: 1, startMinute: 600, endMinute: 660 },
        { weekday: 1, startMinute: 600, endMinute: 660 },
      ],
      field: 'weeklyWorkingHours.1',
    },
    {
      name: 'частичное пересечение',
      intervals: [
        { weekday: 1, startMinute: 600, endMinute: 660 },
        { weekday: 1, startMinute: 630, endMinute: 690 },
      ],
      field: 'weeklyWorkingHours.1',
    },
    {
      name: 'вложенный интервал',
      intervals: [
        { weekday: 1, startMinute: 600, endMinute: 720 },
        { weekday: 1, startMinute: 630, endMinute: 690 },
      ],
      field: 'weeklyWorkingHours.1',
    },
    {
      name: 'покрывающий интервал',
      intervals: [
        { weekday: 1, startMinute: 630, endMinute: 690 },
        { weekday: 1, startMinute: 600, endMinute: 720 },
      ],
      field: 'weeklyWorkingHours.1',
    },
  ])(
    'отклоняет $name с ошибкой конкретной строки',
    async ({ intervals, field }) => {
      const { app, cookie, csrfToken } = await authenticatedOwner()

      const response = await app.inject({
        method: 'PUT',
        url: '/api/owner/availability',
        headers: { cookie, origin, 'x-csrf-token': csrfToken },
        payload: {
          timeZone: 'UTC',
          weeklyWorkingHours: intervals,
          unavailabilityPeriods: [],
        },
      })

      expect(response.statusCode).toBe(422)
      expect(response.json().error).toMatchObject({
        code: 'VALIDATION_ERROR',
        fieldErrors: expect.arrayContaining([
          { field, message: expect.any(String) },
        ]),
      })
    },
  )

  it('отклоняет несуществующую IANA-зону', async () => {
    const { app, cookie, csrfToken } = await authenticatedOwner()

    const response = await app.inject({
      method: 'PUT',
      url: '/api/owner/availability',
      headers: { cookie, origin, 'x-csrf-token': csrfToken },
      payload: {
        timeZone: '+03:00',
        weeklyWorkingHours: [],
        unavailabilityPeriods: [],
      },
    })

    expect(response.statusCode).toBe(422)
    expect(response.json().error).toMatchObject({
      code: 'VALIDATION_ERROR',
      fieldErrors: [{ field: 'timeZone', message: expect.any(String) }],
    })
  })

  it('заменяет существующее расписание и периоды пустыми массивами', async () => {
    const { app, cookie, csrfToken } = await authenticatedOwner()
    const request = {
      method: 'PUT',
      url: '/api/owner/availability',
      headers: { cookie, origin, 'x-csrf-token': csrfToken },
    } as const
    const initial = await app.inject({
      ...request,
      payload: {
        timeZone: 'Europe/Moscow',
        weeklyWorkingHours: [{ weekday: 1, startMinute: 540, endMinute: 1080 }],
        unavailabilityPeriods: [
          {
            startAt: '2027-01-01T09:00:00.000Z',
            endAt: '2027-01-01T10:00:00.000Z',
          },
        ],
      },
    })
    expect(initial.statusCode).toBe(200)

    const response = await app.inject({
      ...request,
      payload: {
        timeZone: 'Asia/Kathmandu',
        weeklyWorkingHours: [],
        unavailabilityPeriods: [],
      },
    })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({
      timeZone: 'Asia/Kathmandu',
      weeklyWorkingHours: [],
      unavailabilityPeriods: [],
    })
  })

  it('сохраняет пересекающиеся периоды без объединения и возвращает серверные ID', async () => {
    const { app, cookie, csrfToken } = await authenticatedOwner()

    const response = await app.inject({
      method: 'PUT',
      url: '/api/owner/availability',
      headers: { cookie, origin, 'x-csrf-token': csrfToken },
      payload: {
        timeZone: 'UTC',
        weeklyWorkingHours: [{ weekday: 4, startMinute: 540, endMinute: 660 }],
        unavailabilityPeriods: [
          {
            startAt: '2027-01-01T09:30:00.000Z',
            endAt: '2027-01-01T11:00:00.000Z',
          },
          {
            startAt: '2027-01-01T09:00:00.000Z',
            endAt: '2027-01-01T10:00:00.000Z',
          },
        ],
      },
    })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({
      timeZone: 'UTC',
      weeklyWorkingHours: [
        {
          id: expect.stringMatching(
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
          ),
          weekday: 4,
          startMinute: 540,
          endMinute: 660,
        },
      ],
      unavailabilityPeriods: [
        {
          id: expect.stringMatching(
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
          ),
          startAt: '2027-01-01T09:00:00.000Z',
          endAt: '2027-01-01T10:00:00.000Z',
        },
        {
          id: expect.stringMatching(
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
          ),
          startAt: '2027-01-01T09:30:00.000Z',
          endAt: '2027-01-01T11:00:00.000Z',
        },
      ],
    })

    const reread = await app.inject({
      method: 'GET',
      url: '/api/owner/availability',
      headers: { cookie },
    })
    expect(reread.json()).toEqual(response.json())
  })

  it.each([
    {
      name: 'нулевую длительность',
      startAt: '2027-01-01T09:00:00.000Z',
      endAt: '2027-01-01T09:00:00.000Z',
      field: 'unavailabilityPeriods.0.endAt',
    },
    {
      name: 'обратный порядок UTC',
      startAt: '2027-01-01T10:00:00.000Z',
      endAt: '2027-01-01T09:00:00.000Z',
      field: 'unavailabilityPeriods.0.endAt',
    },
    {
      name: 'смещение вместо UTC',
      startAt: '2027-01-01T09:00:00.000+03:00',
      endAt: '2027-01-01T10:00:00.000Z',
      field: 'unavailabilityPeriods.0.startAt',
    },
    {
      name: 'отсутствие миллисекунд',
      startAt: '2027-01-01T09:00:00Z',
      endAt: '2027-01-01T10:00:00.000Z',
      field: 'unavailabilityPeriods.0.startAt',
    },
    {
      name: 'несуществующую календарную дату',
      startAt: '2027-02-30T09:00:00.000Z',
      endAt: '2027-03-01T10:00:00.000Z',
      field: 'unavailabilityPeriods.0.startAt',
    },
  ])(
    'отклоняет $name у периода недоступности',
    async ({ startAt, endAt, field }) => {
      const { app, cookie, csrfToken } = await authenticatedOwner()

      const response = await app.inject({
        method: 'PUT',
        url: '/api/owner/availability',
        headers: { cookie, origin, 'x-csrf-token': csrfToken },
        payload: {
          timeZone: 'UTC',
          weeklyWorkingHours: [],
          unavailabilityPeriods: [{ startAt, endAt }],
        },
      })

      expect(response.statusCode).toBe(422)
      expect(response.json().error).toMatchObject({
        code: 'VALIDATION_ERROR',
        fieldErrors: [{ field, message: expect.any(String) }],
      })
    },
  )
})

describe('Защита availability owner-маршрутов', () => {
  it('требует сессию для GET и CSRF для PUT', async () => {
    const app = await createApp()
    const unauthenticated = await app.inject({
      method: 'GET',
      url: '/api/owner/availability',
    })
    expect(unauthenticated.statusCode).toBe(401)
    expect(unauthenticated.json().error.code).toBe('UNAUTHENTICATED')

    const login = await app.inject({
      method: 'POST',
      url: '/api/owner/session',
      headers: { origin },
      payload: { login: 'owner', password },
    })
    const cookie = (login.headers['set-cookie'] as string).split(';', 1)[0]
    const missingCsrf = await app.inject({
      method: 'PUT',
      url: '/api/owner/availability',
      headers: { cookie, origin },
      payload: {
        timeZone: 'UTC',
        weeklyWorkingHours: [],
        unavailabilityPeriods: [],
      },
    })
    expect(missingCsrf.statusCode).toBe(403)
    expect(missingCsrf.json().error.code).toBe('CSRF_INVALID')
  })
})
