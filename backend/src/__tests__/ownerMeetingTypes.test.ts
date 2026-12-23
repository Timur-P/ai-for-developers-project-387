import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Algorithm, hashSync } from '@node-rs/argon2'
import type { FastifyInstance } from 'fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'
import { openDatabase } from '../database.js'

const login = 'owner'
const password = 'correct horse battery staple'
const passwordHash = hashSync(password, { algorithm: Algorithm.Argon2id })
const origin = 'http://localhost:5173'
const initialNow = Date.parse('2026-01-01T00:00:00.000Z')

let app: FastifyInstance | undefined
let testDirectory: string
let databasePath: string
let now: number

beforeEach(async () => {
  testDirectory = await mkdtemp(path.join(tmpdir(), 'call-calendar-'))
  databasePath = path.join(testDirectory, 'calendar.sqlite')
  now = initialNow
})

afterEach(async () => {
  await app?.close()
  app = undefined
  await rm(testDirectory, { recursive: true, force: true })
})

async function createApp() {
  app = await buildApp({
    databasePath,
    logger: false,
    now: () => now,
    owner: {
      login,
      passwordHash,
      csrfSecret: 'test-csrf-secret-with-at-least-256-bits',
      allowedOrigins: [origin],
    },
  })
  return app
}

async function authenticate(target: FastifyInstance) {
  const response = await target.inject({
    method: 'POST',
    url: '/api/owner/session',
    headers: { origin },
    payload: { login, password },
  })
  expect(response.statusCode).toBe(200)
  return {
    cookie: (response.headers['set-cookie'] as string).split(';', 1)[0],
    csrfToken: response.json().csrfToken as string,
  }
}

describe('POST /api/owner/meeting-types', () => {
  it('создаёт активный тип после Unicode trim, сохраняет его и сразу показывает гостям', async () => {
    const currentApp = await createApp()
    const auth = await authenticate(currentApp)

    const response = await currentApp.inject({
      method: 'POST',
      url: '/api/owner/meeting-types',
      headers: {
        cookie: auth.cookie,
        origin,
        'x-csrf-token': auth.csrfToken,
      },
      payload: {
        name: '\u00a0 Знакомство \u2007',
        description: '\u202f Обсудим задачу и ответим на вопросы. \u3000',
        durationMinutes: 30,
      },
    })

    expect(response.statusCode).toBe(201)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.json()).toEqual({
      id: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      ),
      name: 'Знакомство',
      description: 'Обсудим задачу и ответим на вопросы.',
      durationMinutes: 30,
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
    })

    const catalog = await currentApp.inject({
      method: 'GET',
      url: '/api/meeting-types',
    })
    const { status, ...publicFields } = response.json()
    expect(status).toBe('active')
    expect(catalog.json().items).toEqual([
      {
        ...publicFields,
        hasAvailableSlots: false,
      },
    ])

    await currentApp.close()
    app = undefined
    const restarted = await createApp()
    const ownerTypes = await restarted.inject({
      method: 'GET',
      url: '/api/owner/meeting-types?status=active',
      headers: { cookie: auth.cookie },
    })
    expect(ownerTypes.statusCode).toBe(200)
    expect(ownerTypes.json()).toEqual({ items: [response.json()] })
  })

  it('возвращает ошибки полей после trim и принимает точные Unicode-границы', async () => {
    const app = await createApp()
    const auth = await authenticate(app)
    const request = (payload: unknown) =>
      app.inject({
        method: 'POST',
        url: '/api/owner/meeting-types',
        headers: {
          cookie: auth.cookie,
          origin,
          'x-csrf-token': auth.csrfToken,
        },
        payload: payload as Record<string, unknown>,
      })

    const invalid = await request({
      name: '\u00a0\u2007',
      description: 'x'.repeat(2001),
      durationMinutes: 4.5,
    })
    expect(invalid.statusCode).toBe(422)
    expect(invalid.json()).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Проверьте поля формы',
        fieldErrors: [
          {
            field: 'name',
            message: 'Введите название длиной от 1 до 100 символов',
          },
          {
            field: 'description',
            message: 'Введите описание длиной от 1 до 2000 символов',
          },
          {
            field: 'durationMinutes',
            message: 'Введите целую длительность от 5 до 480 минут',
          },
        ],
      },
    })

    const boundaries = [
      {
        name: '😀'.repeat(100),
        description: 'ё'.repeat(2000),
        durationMinutes: 5,
      },
      {
        name: 'x'.repeat(100),
        description: '😀'.repeat(2000),
        durationMinutes: 480,
      },
    ]
    for (const payload of boundaries) {
      const response = await request(payload)
      expect(response.statusCode).toBe(201)
      expect(response.json().name).toBe(payload.name)
      expect(response.json().description).toBe(payload.description)
    }

    for (const payload of [
      { ...boundaries[1], name: '😀'.repeat(101) },
      { ...boundaries[1], description: '😀'.repeat(2001) },
      { ...boundaries[1], durationMinutes: 481 },
      { ...boundaries[1], durationMinutes: 5.5 },
    ]) {
      const response = await request(payload)
      expect(response.statusCode).toBe(422)
      expect(response.json().error.code).toBe('VALIDATION_ERROR')
    }
  })
})

describe('Защита owner meeting types', () => {
  it('требует сессию для чтения и Origin с CSRF для создания', async () => {
    const app = await createApp()
    const unauthenticatedRead = await app.inject({
      method: 'GET',
      url: '/api/owner/meeting-types',
    })
    expect(unauthenticatedRead.statusCode).toBe(401)
    expect(unauthenticatedRead.json().error.code).toBe('UNAUTHENTICATED')

    const unauthenticatedCreate = await app.inject({
      method: 'POST',
      url: '/api/owner/meeting-types',
      payload: { name: 'Звонок', description: 'Описание', durationMinutes: 30 },
    })
    expect(unauthenticatedCreate.statusCode).toBe(401)

    const auth = await authenticate(app)
    const validPayload = {
      name: 'Звонок',
      description: 'Описание',
      durationMinutes: 30,
    }
    const missingCsrf = await app.inject({
      method: 'POST',
      url: '/api/owner/meeting-types',
      headers: { cookie: auth.cookie, origin },
      payload: validPayload,
    })
    expect(missingCsrf.statusCode).toBe(403)
    expect(missingCsrf.json().error.code).toBe('CSRF_INVALID')

    const wrongOrigin = await app.inject({
      method: 'POST',
      url: '/api/owner/meeting-types',
      headers: {
        cookie: auth.cookie,
        origin: 'https://attacker.example',
        'x-csrf-token': auth.csrfToken,
      },
      payload: validPayload,
    })
    expect(wrongOrigin.statusCode).toBe(403)
    expect(wrongOrigin.json().error.code).toBe('CSRF_INVALID')

    const read = await app.inject({
      method: 'GET',
      url: '/api/owner/meeting-types',
      headers: { cookie: auth.cookie },
    })
    expect(read.statusCode).toBe(200)
    expect(read.json()).toEqual({ items: [] })
  })
  it('требует сессию для GET одного типа и Origin с CSRF для PATCH', async () => {
    const app = await createApp()
    const id = '00000000-0000-4000-8000-000000000023'
    const unauthenticatedRead = await app.inject({
      method: 'GET',
      url: `/api/owner/meeting-types/${id}`,
    })
    const unauthenticatedUpdate = await app.inject({
      method: 'PATCH',
      url: `/api/owner/meeting-types/${id}`,
      payload: { name: 'Новое название' },
    })
    expect(unauthenticatedRead.statusCode).toBe(401)
    expect(unauthenticatedUpdate.statusCode).toBe(401)

    const auth = await authenticate(app)
    const missingCsrf = await app.inject({
      method: 'PATCH',
      url: `/api/owner/meeting-types/${id}`,
      headers: { cookie: auth.cookie, origin },
      payload: { name: 'Новое название' },
    })
    const wrongOrigin = await app.inject({
      method: 'PATCH',
      url: `/api/owner/meeting-types/${id}`,
      headers: {
        cookie: auth.cookie,
        origin: 'https://attacker.example',
        'x-csrf-token': auth.csrfToken,
      },
      payload: { name: 'Новое название' },
    })
    expect(missingCsrf.statusCode).toBe(403)
    expect(missingCsrf.json().error.code).toBe('CSRF_INVALID')
    expect(wrongOrigin.statusCode).toBe(403)
    expect(wrongOrigin.json().error.code).toBe('CSRF_INVALID')
  })
})

describe('GET /api/owner/meeting-types/{id}', () => {
  it('возвращает один активный тип владельца', async () => {
    const app = await createApp()
    const auth = await authenticate(app)
    const created = await app.inject({
      method: 'POST',
      url: '/api/owner/meeting-types',
      headers: {
        cookie: auth.cookie,
        origin,
        'x-csrf-token': auth.csrfToken,
      },
      payload: {
        name: 'Знакомство',
        description: 'Обсудим задачу',
        durationMinutes: 30,
      },
    })

    const response = await app.inject({
      method: 'GET',
      url: `/api/owner/meeting-types/${created.json().id}`,
      headers: { cookie: auth.cookie },
    })

    expect(response.statusCode).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.json()).toEqual(created.json())

    const unknownQuery = await app.inject({
      method: 'GET',
      url: `/api/owner/meeting-types/${created.json().id}?unexpected=value`,
      headers: { cookie: auth.cookie },
    })
    expect(unknownQuery.statusCode).toBe(400)
    expect(unknownQuery.json().error.code).toBe('INVALID_REQUEST')
  })
})

describe('PATCH /api/owner/meeting-types/{id}', () => {
  it('частично меняет название, сохраняет UUID, createdAt и позицию в каталогах', async () => {
    const app = await createApp()
    const auth = await authenticate(app)
    const create = async (name: string) => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/owner/meeting-types',
        headers: {
          cookie: auth.cookie,
          origin,
          'x-csrf-token': auth.csrfToken,
        },
        payload: {
          name,
          description: 'Исходное описание',
          durationMinutes: 30,
        },
      })
      return response.json() as {
        id: string
        name: string
        description: string
        durationMinutes: number
        status: string
        createdAt: string
      }
    }
    const first = await create('Первый')
    const second = await create('Второй')
    const before = await app.inject({
      method: 'GET',
      url: '/api/owner/meeting-types?status=active',
      headers: { cookie: auth.cookie },
    })
    const expectedOrder = [first, second].sort((left, right) =>
      left.id.localeCompare(right.id),
    )
    expect(before.json().items).toEqual(expectedOrder)

    now = initialNow + 60_000
    const response = await app.inject({
      method: 'PATCH',
      url: `/api/owner/meeting-types/${first.id}`,
      headers: {
        cookie: auth.cookie,
        origin,
        'x-csrf-token': auth.csrfToken,
      },
      payload: { name: '\u00a0 Исправленный первый \u2007' },
    })

    expect(response.statusCode).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    const expected = { ...first, name: 'Исправленный первый' }
    expect(response.json()).toEqual(expected)

    const ownerList = await app.inject({
      method: 'GET',
      url: '/api/owner/meeting-types?status=active',
      headers: { cookie: auth.cookie },
    })
    expect(ownerList.json().items).toEqual(
      expectedOrder.map((item) => (item.id === first.id ? expected : item)),
    )

    const guestCatalog = await app.inject({
      method: 'GET',
      url: '/api/meeting-types',
    })
    expect(
      guestCatalog.json().items.map((item: { id: string }) => item.id),
    ).toEqual(expectedOrder.map((item) => item.id))
    expect(
      guestCatalog
        .json()
        .items.find((item: { id: string }) => item.id === first.id),
    ).toMatchObject({
      name: 'Исправленный первый',
      description: first.description,
    })
  })

  it('частично меняет описание и длительность без изменения названия', async () => {
    const app = await createApp()
    const auth = await authenticate(app)
    const created = await app.inject({
      method: 'POST',
      url: '/api/owner/meeting-types',
      headers: {
        cookie: auth.cookie,
        origin,
        'x-csrf-token': auth.csrfToken,
      },
      payload: {
        name: 'Звонок',
        description: 'Старое описание',
        durationMinutes: 30,
      },
    })

    const response = await app.inject({
      method: 'PATCH',
      url: `/api/owner/meeting-types/${created.json().id}`,
      headers: {
        cookie: auth.cookie,
        origin,
        'x-csrf-token': auth.csrfToken,
      },
      payload: { description: ' Новое описание ', durationMinutes: 45 },
    })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({
      ...created.json(),
      description: 'Новое описание',
      durationMinutes: 45,
    })
  })

  it('отклоняет изменение архивного и отсутствующего типа явными ошибками', async () => {
    const archivedId = '00000000-0000-4000-8000-000000000023'
    const database = openDatabase(databasePath)
    database
      .prepare(
        `INSERT INTO meeting_types (
          id, name, description, duration_minutes, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        archivedId,
        'Архивный',
        'Неизменное описание',
        30,
        'archived',
        initialNow,
      )
    database.close()
    const app = await createApp()
    const auth = await authenticate(app)

    const archived = await app.inject({
      method: 'GET',
      url: `/api/owner/meeting-types/${archivedId}`,
      headers: { cookie: auth.cookie },
    })
    expect(archived.statusCode).toBe(200)
    expect(archived.json()).toMatchObject({
      id: archivedId,
      status: 'archived',
    })

    const patch = (id: string) =>
      app.inject({
        method: 'PATCH',
        url: `/api/owner/meeting-types/${id}`,
        headers: {
          cookie: auth.cookie,
          origin,
          'x-csrf-token': auth.csrfToken,
        },
        payload: { name: 'Новое название' },
      })
    const archivedUpdate = await patch(archivedId)
    expect(archivedUpdate.statusCode).toBe(409)
    expect(archivedUpdate.json()).toEqual({
      error: {
        code: 'MEETING_TYPE_UNAVAILABLE',
        message: 'Архивный тип встречи нельзя редактировать',
      },
    })
    const afterArchivedUpdate = await app.inject({
      method: 'GET',
      url: `/api/owner/meeting-types/${archivedId}`,
      headers: { cookie: auth.cookie },
    })
    expect(afterArchivedUpdate.json()).toEqual(archived.json())

    const missingId = '00000000-0000-4000-8000-000000000404'
    const missingRead = await app.inject({
      method: 'GET',
      url: `/api/owner/meeting-types/${missingId}`,
      headers: { cookie: auth.cookie },
    })
    const missingUpdate = await patch(missingId)
    for (const response of [missingRead, missingUpdate]) {
      expect(response.statusCode).toBe(404)
      expect(response.json()).toEqual({
        error: {
          code: 'MEETING_TYPE_NOT_FOUND',
          message: 'Тип встречи не найден',
        },
      })
    }
  })
  it('проверяет ограничения только переданных полей и не сохраняет невалидные значения', async () => {
    const app = await createApp()
    const auth = await authenticate(app)
    const created = await app.inject({
      method: 'POST',
      url: '/api/owner/meeting-types',
      headers: {
        cookie: auth.cookie,
        origin,
        'x-csrf-token': auth.csrfToken,
      },
      payload: { name: 'Звонок', description: 'Описание', durationMinutes: 30 },
    })
    const request = (payload: Record<string, unknown>) =>
      app.inject({
        method: 'PATCH',
        url: `/api/owner/meeting-types/${created.json().id}`,
        headers: {
          cookie: auth.cookie,
          origin,
          'x-csrf-token': auth.csrfToken,
        },
        payload,
      })

    const invalid = await request({
      name: '\u00a0\u2007',
      description: '😀'.repeat(2001),
      durationMinutes: 4.5,
    })
    expect(invalid.statusCode).toBe(422)
    expect(invalid.json()).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Проверьте поля формы',
        fieldErrors: [
          {
            field: 'name',
            message: 'Введите название длиной от 1 до 100 символов',
          },
          {
            field: 'description',
            message: 'Введите описание длиной от 1 до 2000 символов',
          },
          {
            field: 'durationMinutes',
            message: 'Введите целую длительность от 5 до 480 минут',
          },
        ],
      },
    })

    const boundaries = await request({
      name: '😀'.repeat(100),
      description: '😀'.repeat(2000),
      durationMinutes: 480,
    })
    expect(boundaries.statusCode).toBe(200)
    expect(boundaries.json()).toMatchObject({
      name: '😀'.repeat(100),
      description: '😀'.repeat(2000),
      durationMinutes: 480,
    })

    for (const payload of [{}, { unexpected: true }]) {
      const response = await request(payload)
      expect(response.statusCode).toBe(400)
      expect(response.json().error.code).toBe('INVALID_REQUEST')
    }

    const unknownQuery = await app.inject({
      method: 'PATCH',
      url: `/api/owner/meeting-types/${created.json().id}?unexpected=value`,
      headers: {
        cookie: auth.cookie,
        origin,
        'x-csrf-token': auth.csrfToken,
      },
      payload: { name: 'Другое название' },
    })
    expect(unknownQuery.statusCode).toBe(400)
    expect(unknownQuery.json().error.code).toBe('INVALID_REQUEST')
  })
})

describe('GET /api/owner/meeting-types', () => {
  it('фильтрует статус, сортирует по createdAt и id и разрешает одинаковые названия', async () => {
    const database = openDatabase(databasePath)
    database
      .prepare(
        `INSERT INTO meeting_types (
          id, name, description, duration_minutes, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        '00000000-0000-4000-8000-000000000000',
        'Архивный',
        'Старый тип',
        15,
        'archived',
        initialNow - 1000,
      )
    database.close()
    const app = await createApp()
    const auth = await authenticate(app)
    const create = () =>
      app.inject({
        method: 'POST',
        url: '/api/owner/meeting-types',
        headers: {
          cookie: auth.cookie,
          origin,
          'x-csrf-token': auth.csrfToken,
        },
        payload: {
          name: 'Одинаковое название',
          description: 'Дубликаты разрешены',
          durationMinutes: 30,
        },
      })
    const first = (await create()).json()
    const second = (await create()).json()
    expect(first.id).not.toBe(second.id)

    const active = await app.inject({
      method: 'GET',
      url: '/api/owner/meeting-types?status=active',
      headers: { cookie: auth.cookie },
    })
    expect(active.statusCode).toBe(200)
    expect(active.json().items).toEqual(
      [first, second].sort((left, right) => left.id.localeCompare(right.id)),
    )

    const archived = await app.inject({
      method: 'GET',
      url: '/api/owner/meeting-types?status=archived',
      headers: { cookie: auth.cookie },
    })
    expect(archived.json()).toEqual({
      items: [
        {
          id: '00000000-0000-4000-8000-000000000000',
          name: 'Архивный',
          description: 'Старый тип',
          durationMinutes: 15,
          status: 'archived',
          createdAt: '2025-12-31T23:59:59.000Z',
        },
      ],
    })

    const invalidStatus = await app.inject({
      method: 'GET',
      url: '/api/owner/meeting-types?status=deleted',
      headers: { cookie: auth.cookie },
    })
    expect(invalidStatus.statusCode).toBe(400)
    expect(invalidStatus.json().error.code).toBe('INVALID_REQUEST')
  })
})

describe('POST /api/owner/meeting-types/{id}/archive', () => {
  it('идемпотентно архивирует тип, скрывает его от гостей и сохраняет в owner-архиве', async () => {
    const app = await createApp()
    const auth = await authenticate(app)
    const create = async (name: string) => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/owner/meeting-types',
        headers: {
          cookie: auth.cookie,
          origin,
          'x-csrf-token': auth.csrfToken,
        },
        payload: { name, description: 'Описание', durationMinutes: 30 },
      })
      return response.json() as {
        id: string
        name: string
        description: string
        durationMinutes: number
        status: string
        createdAt: string
      }
    }
    const first = await create('Первый')
    now = initialNow + 1000
    const second = await create('Второй')
    const archive = (id: string) =>
      app.inject({
        method: 'POST',
        url: `/api/owner/meeting-types/${id}/archive`,
        headers: {
          cookie: auth.cookie,
          origin,
          'x-csrf-token': auth.csrfToken,
        },
      })

    const response = await archive(first.id)
    expect(response.statusCode).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    const archived = { ...first, status: 'archived' }
    expect(response.json()).toEqual(archived)

    const repeated = await archive(first.id)
    expect(repeated.statusCode).toBe(200)
    expect(repeated.json()).toEqual(archived)

    const active = await app.inject({
      method: 'GET',
      url: '/api/owner/meeting-types?status=active',
      headers: { cookie: auth.cookie },
    })
    const archivedList = await app.inject({
      method: 'GET',
      url: '/api/owner/meeting-types?status=archived',
      headers: { cookie: auth.cookie },
    })
    const catalog = await app.inject({
      method: 'GET',
      url: '/api/meeting-types',
    })
    expect(active.json().items).toEqual([second])
    expect(archivedList.json().items).toEqual([archived])
    expect(catalog.json().items.map((item: { id: string }) => item.id)).toEqual(
      [second.id],
    )

    expect((await archive(second.id)).statusCode).toBe(200)
    const emptyCatalog = await app.inject({
      method: 'GET',
      url: '/api/meeting-types',
    })
    expect(emptyCatalog.statusCode).toBe(200)
    expect(emptyCatalog.json()).toEqual({ items: [] })
  })
})

describe('POST /api/owner/meeting-types/{id}/restore', () => {
  it('идемпотентно восстанавливает тот же ресурс на прежнюю позицию', async () => {
    const app = await createApp()
    const auth = await authenticate(app)
    const create = async (name: string) => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/owner/meeting-types',
        headers: {
          cookie: auth.cookie,
          origin,
          'x-csrf-token': auth.csrfToken,
        },
        payload: { name, description: 'Описание', durationMinutes: 30 },
      })
      return response.json() as {
        id: string
        name: string
        description: string
        durationMinutes: number
        status: string
        createdAt: string
      }
    }
    const first = await create('Первый')
    now = initialNow + 1000
    const second = await create('Второй')
    now = initialNow + 2000
    const third = await create('Третий')
    const changeState = (id: string, operation: 'archive' | 'restore') =>
      app.inject({
        method: 'POST',
        url: `/api/owner/meeting-types/${id}/${operation}`,
        headers: {
          cookie: auth.cookie,
          origin,
          'x-csrf-token': auth.csrfToken,
        },
      })
    expect((await changeState(second.id, 'archive')).statusCode).toBe(200)

    now = initialNow + 60_000
    const response = await changeState(second.id, 'restore')
    expect(response.statusCode).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.json()).toEqual(second)

    const repeated = await changeState(second.id, 'restore')
    expect(repeated.statusCode).toBe(200)
    expect(repeated.json()).toEqual(second)

    const active = await app.inject({
      method: 'GET',
      url: '/api/owner/meeting-types?status=active',
      headers: { cookie: auth.cookie },
    })
    const archived = await app.inject({
      method: 'GET',
      url: '/api/owner/meeting-types?status=archived',
      headers: { cookie: auth.cookie },
    })
    const catalog = await app.inject({
      method: 'GET',
      url: '/api/meeting-types',
    })
    expect(active.json().items).toEqual([first, second, third])
    expect(archived.json()).toEqual({ items: [] })
    expect(catalog.json().items.map((item: { id: string }) => item.id)).toEqual(
      [first.id, second.id, third.id],
    )
    expect(catalog.json().items[1]).toMatchObject({
      id: second.id,
      createdAt: second.createdAt,
    })
  })
})

describe('Ошибки archive и restore', () => {
  it('требует owner-сессию, Origin и CSRF для обеих операций', async () => {
    const app = await createApp()
    const id = '00000000-0000-4000-8000-000000000024'
    for (const operation of ['archive', 'restore']) {
      const unauthenticated = await app.inject({
        method: 'POST',
        url: `/api/owner/meeting-types/${id}/${operation}`,
      })
      expect(unauthenticated.statusCode).toBe(401)
      expect(unauthenticated.json().error.code).toBe('UNAUTHENTICATED')
    }

    const auth = await authenticate(app)
    for (const operation of ['archive', 'restore']) {
      const missingCsrf = await app.inject({
        method: 'POST',
        url: `/api/owner/meeting-types/${id}/${operation}`,
        headers: { cookie: auth.cookie, origin },
      })
      const wrongOrigin = await app.inject({
        method: 'POST',
        url: `/api/owner/meeting-types/${id}/${operation}`,
        headers: {
          cookie: auth.cookie,
          origin: 'https://attacker.example',
          'x-csrf-token': auth.csrfToken,
        },
      })
      expect(missingCsrf.statusCode).toBe(403)
      expect(missingCsrf.json().error.code).toBe('CSRF_INVALID')
      expect(wrongOrigin.statusCode).toBe(403)
      expect(wrongOrigin.json().error.code).toBe('CSRF_INVALID')
    }
  })

  it('возвращает 404 MEETING_TYPE_NOT_FOUND для отсутствующего типа', async () => {
    const app = await createApp()
    const auth = await authenticate(app)
    const id = '00000000-0000-4000-8000-000000000404'
    for (const operation of ['archive', 'restore']) {
      const response = await app.inject({
        method: 'POST',
        url: `/api/owner/meeting-types/${id}/${operation}`,
        headers: {
          cookie: auth.cookie,
          origin,
          'x-csrf-token': auth.csrfToken,
        },
      })
      expect(response.statusCode).toBe(404)
      expect(response.headers['cache-control']).toBe('no-store')
      expect(response.json()).toEqual({
        error: {
          code: 'MEETING_TYPE_NOT_FOUND',
          message: 'Тип встречи не найден',
        },
      })
    }
  })
})

describe('DELETE /api/owner/meeting-types/{id}', () => {
  it('безвозвратно удаляет неиспользованный тип и не связывает старую ссылку с новым ресурсом', async () => {
    const app = await createApp()
    const auth = await authenticate(app)
    const input = {
      name: 'Ошибочный тип',
      description: 'Этот тип создали по ошибке',
      durationMinutes: 30,
    }
    const create = () =>
      app.inject({
        method: 'POST',
        url: '/api/owner/meeting-types',
        headers: {
          cookie: auth.cookie,
          origin,
          'x-csrf-token': auth.csrfToken,
        },
        payload: input,
      })
    const created = await create()
    expect(created.statusCode).toBe(201)
    const original = created.json()
    const oldUrl = `/api/meeting-types/${original.id}`
    expect((await app.inject({ method: 'GET', url: oldUrl })).statusCode).toBe(
      200,
    )

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/owner/meeting-types/${original.id}`,
      headers: {
        cookie: auth.cookie,
        origin,
        'x-csrf-token': auth.csrfToken,
      },
    })

    expect(deleted.statusCode).toBe(204)
    expect(deleted.body).toBe('')
    expect(deleted.headers['cache-control']).toBe('no-store')
    for (const url of [
      `/api/meeting-types/${original.id}`,
      `/api/owner/meeting-types/${original.id}`,
    ]) {
      const response = await app.inject({
        method: 'GET',
        url,
        headers: { cookie: auth.cookie },
      })
      expect(response.statusCode).toBe(404)
      expect(response.json().error.code).toBe('MEETING_TYPE_NOT_FOUND')
    }

    now = initialNow + 1000
    const recreated = await create()
    expect(recreated.statusCode).toBe(201)
    expect(recreated.json().id).not.toBe(original.id)
    expect(recreated.json().createdAt).toBe('2026-01-01T00:00:01.000Z')
    expect(recreated.json().createdAt).not.toBe(original.createdAt)

    const oldLink = await app.inject({ method: 'GET', url: oldUrl })
    expect(oldLink.statusCode).toBe(404)
    expect(oldLink.json().error.code).toBe('MEETING_TYPE_NOT_FOUND')
    const newLink = await app.inject({
      method: 'GET',
      url: `/api/meeting-types/${recreated.json().id}`,
    })
    expect(newLink.statusCode).toBe(200)
    expect(newLink.json().id).toBe(recreated.json().id)
  })

  it('сохраняет снимок и историю после редактирования, архивирования, восстановления и отклонённого удаления', async () => {
    const app = await createApp()
    const auth = await authenticate(app)
    const ownerHeaders = {
      cookie: auth.cookie,
      origin,
      'x-csrf-token': auth.csrfToken,
    }
    const created = await app.inject({
      method: 'POST',
      url: '/api/owner/meeting-types',
      headers: ownerHeaders,
      payload: {
        name: 'Исходное название',
        description: 'Исходное описание',
        durationMinutes: 30,
      },
    })
    const meetingType = created.json()
    const availability = await app.inject({
      method: 'PUT',
      url: '/api/owner/availability',
      headers: ownerHeaders,
      payload: {
        timeZone: 'UTC',
        weeklyWorkingHours: [{ weekday: 4, startMinute: 540, endMinute: 720 }],
        unavailabilityPeriods: [],
      },
    })
    expect(availability.statusCode).toBe(200)
    const booking = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'Idempotency-Key': 'delete-history-test' },
      payload: {
        meetingTypeId: meetingType.id,
        startAt: '2026-01-01T09:00:00.000Z',
        expectedDurationMinutes: 30,
        guest: { name: 'Ада Лавлейс', phone: '+79991234567' },
      },
    })
    expect(booking.statusCode).toBe(201)

    const database = openDatabase(databasePath)
    const bookingRows = () =>
      database
        .prepare(
          `SELECT id, meeting_type_id, meeting_type_name,
                  meeting_type_description, duration_minutes,
                  starts_at, ends_at, created_at, status
           FROM bookings`,
        )
        .all()
    const expectedBooking = {
      id: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      ),
      meeting_type_id: meetingType.id,
      meeting_type_name: 'Исходное название',
      meeting_type_description: 'Исходное описание',
      duration_minutes: 30,
      starts_at: Date.parse('2026-01-01T09:00:00.000Z'),
      ends_at: Date.parse('2026-01-01T09:30:00.000Z'),
      created_at: initialNow,
      status: 'confirmed',
    }
    expect(bookingRows()).toEqual([expectedBooking])

    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/owner/meeting-types/${meetingType.id}`,
      headers: ownerHeaders,
      payload: {
        name: 'Новое название',
        description: 'Новое описание',
        durationMinutes: 45,
      },
    })
    expect(updated.statusCode).toBe(200)
    expect(bookingRows()).toEqual([expectedBooking])

    const remove = () =>
      app.inject({
        method: 'DELETE',
        url: `/api/owner/meeting-types/${meetingType.id}`,
        headers: ownerHeaders,
      })
    const rejected = await remove()
    expect(rejected.statusCode).toBe(409)
    expect(rejected.headers['cache-control']).toBe('no-store')
    expect(rejected.json()).toEqual({
      error: {
        code: 'MEETING_TYPE_HAS_BOOKINGS',
        message: 'Нельзя удалить тип встречи с бронированиями',
      },
    })
    const retained = await app.inject({
      method: 'GET',
      url: `/api/owner/meeting-types/${meetingType.id}`,
      headers: { cookie: auth.cookie },
    })
    expect(retained.statusCode).toBe(200)
    expect(retained.json()).toEqual(updated.json())
    expect(bookingRows()).toEqual([expectedBooking])

    for (const operation of ['archive', 'restore']) {
      const changed = await app.inject({
        method: 'POST',
        url: `/api/owner/meeting-types/${meetingType.id}/${operation}`,
        headers: ownerHeaders,
      })
      expect(changed.statusCode).toBe(200)
      expect(bookingRows()).toEqual([expectedBooking])
      if (operation === 'archive') {
        expect((await remove()).statusCode).toBe(409)
        expect(bookingRows()).toEqual([expectedBooking])
      }
    }

    expect(
      database
        .prepare('SELECT COUNT(*) AS count FROM idempotency_records')
        .get(),
    ).toEqual({ count: 1 })
    expect(
      database
        .prepare('SELECT COUNT(*) AS count FROM confirmation_tokens')
        .get(),
    ).toEqual({ count: 1 })
    expect(database.prepare('PRAGMA foreign_keys').get()).toEqual({
      foreign_keys: 1,
    })
    expect(() =>
      database
        .prepare('DELETE FROM meeting_types WHERE id = ?')
        .run(meetingType.id),
    ).toThrow(/FOREIGN KEY constraint failed/)
    expect(bookingRows()).toEqual([expectedBooking])
    database.close()
  })

  it('требует owner-сессию, Origin и CSRF, удаляет архивный неиспользованный тип и возвращает явные 404', async () => {
    const app = await createApp()
    const id = '00000000-0000-4000-8000-000000000031'
    const unauthenticated = await app.inject({
      method: 'DELETE',
      url: `/api/owner/meeting-types/${id}`,
    })
    expect(unauthenticated.statusCode).toBe(401)
    expect(unauthenticated.json().error.code).toBe('UNAUTHENTICATED')

    const auth = await authenticate(app)
    const missingCsrf = await app.inject({
      method: 'DELETE',
      url: `/api/owner/meeting-types/${id}`,
      headers: { cookie: auth.cookie, origin },
    })
    const wrongOrigin = await app.inject({
      method: 'DELETE',
      url: `/api/owner/meeting-types/${id}`,
      headers: {
        cookie: auth.cookie,
        origin: 'https://attacker.example',
        'x-csrf-token': auth.csrfToken,
      },
    })
    for (const response of [missingCsrf, wrongOrigin]) {
      expect(response.statusCode).toBe(403)
      expect(response.json().error.code).toBe('CSRF_INVALID')
    }

    const ownerHeaders = {
      cookie: auth.cookie,
      origin,
      'x-csrf-token': auth.csrfToken,
    }
    const created = await app.inject({
      method: 'POST',
      url: '/api/owner/meeting-types',
      headers: ownerHeaders,
      payload: {
        name: 'Архивный неиспользованный',
        description: 'Можно удалить без потери истории',
        durationMinutes: 15,
      },
    })
    const archived = await app.inject({
      method: 'POST',
      url: `/api/owner/meeting-types/${created.json().id}/archive`,
      headers: ownerHeaders,
    })
    expect(archived.statusCode).toBe(200)
    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/owner/meeting-types/${created.json().id}`,
      headers: ownerHeaders,
    })
    expect(deleted.statusCode).toBe(204)
    const archivedList = await app.inject({
      method: 'GET',
      url: '/api/owner/meeting-types?status=archived',
      headers: { cookie: auth.cookie },
    })
    expect(archivedList.json()).toEqual({ items: [] })

    const repeated = await app.inject({
      method: 'DELETE',
      url: `/api/owner/meeting-types/${created.json().id}`,
      headers: ownerHeaders,
    })
    const missing = await app.inject({
      method: 'DELETE',
      url: `/api/owner/meeting-types/${id}`,
      headers: ownerHeaders,
    })
    for (const response of [repeated, missing]) {
      expect(response.statusCode).toBe(404)
      expect(response.headers['cache-control']).toBe('no-store')
      expect(response.json()).toEqual({
        error: {
          code: 'MEETING_TYPE_NOT_FOUND',
          message: 'Тип встречи не найден',
        },
      })
    }
    const unknownQuery = await app.inject({
      method: 'DELETE',
      url: `/api/owner/meeting-types/${id}?unexpected=value`,
      headers: ownerHeaders,
    })
    expect(unknownQuery.statusCode).toBe(400)
    expect(unknownQuery.json().error.code).toBe('INVALID_REQUEST')
  })
})
