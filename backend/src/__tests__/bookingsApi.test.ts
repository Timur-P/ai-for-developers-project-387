import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { FastifyInstance } from 'fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'
import { replaceAvailability } from '../availability.js'
import { openDatabase } from '../database.js'

const meetingTypeId = '00000000-0000-4000-8000-000000000001'
const now = Date.parse('2027-01-01T08:00:00.000Z')
const payload = {
  meetingTypeId,
  startAt: '2027-01-01T09:00:00.000Z',
  expectedDurationMinutes: 30,
  guest: {
    name: ' Ада Лавлейс ',
    phone: '+7 (999) 123-45-67',
    email: null,
  },
}

let testDirectory: string
let databasePath: string
let app: FastifyInstance

beforeEach(async () => {
  testDirectory = await mkdtemp(path.join(tmpdir(), 'call-calendar-'))
  databasePath = path.join(testDirectory, 'calendar.sqlite')
  const database = openDatabase(databasePath)
  database
    .prepare(
      `INSERT INTO meeting_types (
        id, name, description, duration_minutes, status, created_at
      ) VALUES (?, ?, ?, ?, 'active', ?)`,
    )
    .run(
      meetingTypeId,
      'Знакомство',
      'Обсудим задачу.',
      30,
      Date.parse('2026-01-01T00:00:00.000Z'),
    )
  replaceAvailability(database, {
    timeZone: 'UTC',
    weeklyWorkingHours: [{ weekday: 5, startMinute: 540, endMinute: 720 }],
    unavailabilityPeriods: [],
  })
  database.close()
  app = await buildApp({ databasePath, logger: false, now: () => now })
})

afterEach(async () => {
  await app.close()
  await rm(testDirectory, { recursive: true, force: true })
})

describe('POST /api/bookings', () => {
  it('создаёт публичный снимок без UUID и контактов, а повтор возвращает 200 и новый токен', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'Idempotency-Key': 'api-key-1' },
      payload,
    })

    expect(created.statusCode).toBe(201)
    expect(created.headers['cache-control']).toBe('no-store')
    expect(created.json()).toEqual({
      booking: {
        meetingType: {
          name: 'Знакомство',
          description: 'Обсудим задачу.',
          durationMinutes: 30,
        },
        startAt: '2027-01-01T09:00:00.000Z',
        endAt: '2027-01-01T09:30:00.000Z',
        status: 'confirmed',
      },
      confirmationToken: expect.any(String),
    })
    expect(created.body).not.toContain(meetingTypeId)
    expect(created.body).not.toContain('Ада')
    expect(created.body).not.toContain('999')

    const replayed = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'Idempotency-Key': 'api-key-1' },
      payload: {
        ...payload,
        guest: { name: 'Ада Лавлейс', phone: '+79991234567', comment: null },
      },
    })
    expect(replayed.statusCode).toBe(200)
    expect(replayed.json().booking).toEqual(created.json().booking)
    expect(replayed.json().confirmationToken).not.toBe(
      created.json().confirmationToken,
    )
  })

  it('требует видимый ASCII Idempotency-Key и возвращает ошибки полей гостя', async () => {
    const missingKey = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      payload,
    })
    expect(missingKey.statusCode).toBe(400)
    expect(missingKey.json().error.code).toBe('INVALID_REQUEST')

    const invalidKey = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'Idempotency-Key': 'bad key' },
      payload,
    })
    expect(invalidKey.statusCode).toBe(400)
    expect(invalidKey.json().error.code).toBe('INVALID_REQUEST')

    const invalidGuest = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'Idempotency-Key': 'invalid-guest' },
      payload: {
        ...payload,
        guest: { name: ' ', phone: '999', email: 'wrong', comment: null },
      },
    })
    expect(invalidGuest.statusCode).toBe(422)
    expect(invalidGuest.json()).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Проверьте данные гостя',
        fieldErrors: [
          { field: 'guest.name', message: expect.any(String) },
          { field: 'guest.phone', message: expect.any(String) },
          { field: 'guest.email', message: expect.any(String) },
        ],
      },
    })
  })

  it('различает отсутствующий, архивный и изменённый тип', async () => {
    const changed = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'Idempotency-Key': 'changed-type' },
      payload: { ...payload, expectedDurationMinutes: 45 },
    })
    expect(changed.statusCode).toBe(409)
    expect(changed.json().error.code).toBe('MEETING_TYPE_CHANGED')

    const missing = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'Idempotency-Key': 'missing-type' },
      payload: {
        ...payload,
        meetingTypeId: '00000000-0000-4000-8000-000000000099',
      },
    })
    expect(missing.statusCode).toBe(404)
    expect(missing.json().error.code).toBe('MEETING_TYPE_NOT_FOUND')

    const database = openDatabase(databasePath)
    database
      .prepare("UPDATE meeting_types SET status = 'archived' WHERE id = ?")
      .run(meetingTypeId)
    database.close()
    const archived = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'Idempotency-Key': 'archived-type' },
      payload,
    })
    expect(archived.statusCode).toBe(409)
    expect(archived.json().error.code).toBe('MEETING_TYPE_UNAVAILABLE')
  })

  it('различает сетку, доступность, overlap и конфликт ключа', async () => {
    const offGrid = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'Idempotency-Key': 'off-grid' },
      payload: { ...payload, startAt: '2027-01-01T09:10:00.000Z' },
    })
    expect(offGrid.statusCode).toBe(422)
    expect(offGrid.json().error.code).toBe('SLOT_INVALID')

    const unavailable = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'Idempotency-Key': 'unavailable' },
      payload: { ...payload, startAt: '2027-01-01T12:00:00.000Z' },
    })
    expect(unavailable.statusCode).toBe(409)
    expect(unavailable.json().error.code).toBe('SLOT_UNAVAILABLE')

    const created = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'Idempotency-Key': 'first' },
      payload,
    })
    expect(created.statusCode).toBe(201)
    const conflict = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'Idempotency-Key': 'conflict' },
      payload: { ...payload, startAt: '2027-01-01T09:15:00.000Z' },
    })
    expect(conflict.statusCode).toBe(409)
    expect(conflict.json().error.code).toBe('SLOT_CONFLICT')

    const keyConflict = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'Idempotency-Key': 'first' },
      payload: { ...payload, startAt: '2027-01-01T10:00:00.000Z' },
    })
    expect(keyConflict.statusCode).toBe(409)
    expect(keyConflict.json().error.code).toBe('IDEMPOTENCY_KEY_CONFLICT')
  })

  it('сохраняет тему звонка, обрезает пробелы и хранит пробелы как отсутствие темы', async () => {
    const withTopic = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'Idempotency-Key': 'topic-1' },
      payload: {
        ...payload,
        guest: { ...payload.guest, topic: '  Обсудить план  ' },
      },
    })
    expect(withTopic.statusCode).toBe(201)

    const blankTopic = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'Idempotency-Key': 'topic-2' },
      payload: {
        ...payload,
        startAt: '2027-01-01T10:00:00.000Z',
        guest: { ...payload.guest, topic: '   ' },
      },
    })
    expect(blankTopic.statusCode).toBe(201)

    const database = openDatabase(databasePath)
    const topics = database
      .prepare('SELECT guest_topic FROM bookings ORDER BY starts_at')
      .all() as { guest_topic: string | null }[]
    database.close()
    expect(topics).toEqual([
      { guest_topic: 'Обсудить план' },
      { guest_topic: null },
    ])
  })

  it('отклоняет тему длиннее 200 символов с ошибкой поля guest.topic', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'Idempotency-Key': 'topic-too-long' },
      payload: {
        ...payload,
        guest: { ...payload.guest, topic: 'т'.repeat(201) },
      },
    })

    expect(response.statusCode).toBe(422)
    expect(response.json()).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Проверьте данные гостя',
        fieldErrors: [
          {
            field: 'guest.topic',
            message: 'Тема звонка не должна превышать 200 символов',
          },
        ],
      },
    })
  })

  it('отклоняет конфликтующее время независимо от темы', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'Idempotency-Key': 'topic-conflict-first' },
      payload: {
        ...payload,
        guest: { ...payload.guest, topic: 'Первая тема' },
      },
    })
    expect(created.statusCode).toBe(201)

    const conflict = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'Idempotency-Key': 'topic-conflict-second' },
      payload: {
        ...payload,
        startAt: '2027-01-01T09:15:00.000Z',
        guest: { ...payload.guest, topic: 'Вторая тема' },
      },
    })
    expect(conflict.statusCode).toBe(409)
    expect(conflict.json().error.code).toBe('SLOT_CONFLICT')
  })

  it('ограничивает частоту создания по IP и возвращает Retry-After', async () => {
    for (let index = 0; index < 30; index += 1) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/bookings',
        headers: { 'Idempotency-Key': `rate-${index}` },
        payload: {
          ...payload,
          meetingTypeId: '00000000-0000-4000-8000-000000000099',
        },
      })
      expect(response.statusCode).toBe(404)
    }

    const limited = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'Idempotency-Key': 'rate-limited' },
      payload,
    })
    expect(limited.statusCode).toBe(429)
    expect(limited.headers['retry-after']).toBe('60')
    expect(limited.json().error.code).toBe('RATE_LIMITED')
  })
})

describe('GET /api/confirmations/{token}', () => {
  it('возвращает безопасный 404 для неверного токена', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/confirmations/not-a-token',
    })

    expect(response.statusCode).toBe(404)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.json()).toEqual({
      error: {
        code: 'CONFIRMATION_NOT_FOUND',
        message: 'Подтверждение записи не найдено',
      },
    })
  })

  it('загружает публичный снимок по каждому выданному токену без контактов, UUID и idempotency-данных', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'Idempotency-Key': 'confirmation-private-key' },
      payload: {
        ...payload,
        guest: {
          name: 'Ада Лавлейс',
          phone: '+79991234567',
          email: 'ada@example.com',
          comment: 'Секретный комментарий',
        },
      },
    })
    const replayed = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'Idempotency-Key': 'confirmation-private-key' },
      payload: {
        ...payload,
        guest: {
          name: 'Ада Лавлейс',
          phone: '+79991234567',
          email: 'ada@example.com',
          comment: 'Секретный комментарий',
        },
      },
    })
    expect(created.statusCode).toBe(201)
    expect(replayed.statusCode).toBe(200)
    expect(created.json().confirmationToken).toMatch(/^[A-Za-z0-9_-]{43}$/)

    const database = openDatabase(databasePath)
    const booking = database.prepare('SELECT id FROM bookings').get() as {
      id: string
    }
    database.close()

    for (const { confirmationToken } of [created.json(), replayed.json()]) {
      const response = await app.inject({
        method: 'GET',
        url: `/api/confirmations/${confirmationToken}`,
      })

      expect(response.statusCode).toBe(200)
      expect(response.headers['cache-control']).toBe('no-store')
      expect(response.json()).toEqual(created.json().booking)
      for (const privateValue of [
        booking.id,
        meetingTypeId,
        'confirmation-private-key',
        'Ада Лавлейс',
        '+79991234567',
        'ada@example.com',
        'Секретный комментарий',
        'idempotency',
      ]) {
        expect(response.body).not.toContain(privateValue)
      }
    }
  })
})
