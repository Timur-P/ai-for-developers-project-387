import { Algorithm, hashSync } from '@node-rs/argon2'
import type { FastifyInstance } from 'fastify'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'
import { openDatabase } from '../database.js'

const now = Date.parse('2027-01-15T12:00:00.000Z')
const origin = 'http://localhost:5173'
const login = 'owner'
const password = 'correct horse battery staple'
const passwordHash = hashSync(password, { algorithm: Algorithm.Argon2id })
const activeMeetingTypeId = '00000000-0000-4000-8000-000000000001'

let testDirectory: string
let databasePath: string
let app: FastifyInstance
let cookie: string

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
      activeMeetingTypeId,
      'Текущее название',
      'Текущее описание',
      60,
      Date.parse('2026-01-01T00:00:00.000Z'),
    )
  database.close()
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
  const session = await app.inject({
    method: 'POST',
    url: '/api/owner/session',
    headers: { origin },
    payload: { login, password },
  })
  cookie = (session.headers['set-cookie'] as string).split(';', 1)[0]
})

afterEach(async () => {
  await app.close()
  await rm(testDirectory, { recursive: true, force: true })
})

interface BookingSeed {
  id: string
  startAt: string
  endAt: string
  name?: string
  email?: string | null
  comment?: string | null
  topic?: string | null
}

function insertBooking(seed: BookingSeed) {
  const database = openDatabase(databasePath)
  database
    .prepare(
      `INSERT INTO bookings (
        id, meeting_type_id, meeting_type_name, meeting_type_description,
        duration_minutes, guest_name, guest_phone, guest_email, guest_comment,
        guest_topic, starts_at, ends_at, created_at, status
      ) VALUES (?, ?, ?, ?, 30, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed')`,
    )
    .run(
      seed.id,
      activeMeetingTypeId,
      'Название при записи',
      'Описание при записи',
      seed.name ?? 'Ада Лавлейс',
      '+79991234567',
      seed.email === undefined ? 'ada@example.test' : seed.email,
      seed.comment === undefined ? 'Подготовить отчёт' : seed.comment,
      seed.topic === undefined ? 'Обсудить план' : seed.topic,
      Date.parse(seed.startAt),
      Date.parse(seed.endAt),
      Date.parse('2027-01-01T09:00:00.000Z'),
    )
  database.close()
}

describe('GET /api/owner/bookings', () => {
  it('требует сессию и возвращает пустую первую страницу upcoming по умолчанию', async () => {
    const unauthenticated = await app.inject({
      method: 'GET',
      url: '/api/owner/bookings',
    })
    expect(unauthenticated.statusCode).toBe(401)
    expect(unauthenticated.json().error.code).toBe('UNAUTHENTICATED')

    const response = await app.inject({
      method: 'GET',
      url: '/api/owner/bookings',
      headers: { cookie },
    })

    expect(response.statusCode).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.json()).toEqual({ items: [], nextCursor: null })
  })

  it('разделяет встречи по endAt, сортирует очередь и историю и возвращает снимок с контактами', async () => {
    insertBooking({
      id: '00000000-0000-4000-8000-000000000101',
      startAt: '2027-01-15T11:30:00.000Z',
      endAt: '2027-01-15T12:30:00.000Z',
    })
    insertBooking({
      id: '00000000-0000-4000-8000-000000000102',
      startAt: '2027-01-15T13:00:00.000Z',
      endAt: '2027-01-15T13:30:00.000Z',
      name: 'Будущий гость',
      email: null,
      comment: null,
      topic: null,
    })
    insertBooking({
      id: '00000000-0000-4000-8000-000000000103',
      startAt: '2027-01-15T11:00:00.000Z',
      endAt: '2027-01-15T12:00:00.000Z',
      name: 'Завершившийся гость',
    })
    insertBooking({
      id: '00000000-0000-4000-8000-000000000104',
      startAt: '2027-01-15T08:00:00.000Z',
      endAt: '2027-01-15T08:30:00.000Z',
      name: 'Ранний гость',
    })
    const database = openDatabase(databasePath)
    database
      .prepare(
        `UPDATE meeting_types
         SET name = 'Изменённое название', description = 'Изменённое описание',
             duration_minutes = 60, status = 'archived'
         WHERE id = ?`,
      )
      .run(activeMeetingTypeId)
    database.close()

    const upcoming = await app.inject({
      method: 'GET',
      url: '/api/owner/bookings?view=upcoming',
      headers: { cookie },
    })
    const past = await app.inject({
      method: 'GET',
      url: '/api/owner/bookings?view=past',
      headers: { cookie },
    })

    expect(upcoming.statusCode).toBe(200)
    expect(
      upcoming.json().items.map((item: { id: string }) => item.id),
    ).toEqual([
      '00000000-0000-4000-8000-000000000101',
      '00000000-0000-4000-8000-000000000102',
    ])
    expect(upcoming.json().items[0]).toEqual({
      id: '00000000-0000-4000-8000-000000000101',
      meetingType: {
        id: activeMeetingTypeId,
        status: 'archived',
      },
      meetingTypeSnapshot: {
        name: 'Название при записи',
        description: 'Описание при записи',
        durationMinutes: 30,
      },
      guest: {
        name: 'Ада Лавлейс',
        phone: '+79991234567',
        email: 'ada@example.test',
        comment: 'Подготовить отчёт',
        topic: 'Обсудить план',
      },
      startAt: '2027-01-15T11:30:00.000Z',
      endAt: '2027-01-15T12:30:00.000Z',
      createdAt: '2027-01-01T09:00:00.000Z',
      status: 'confirmed',
    })
    expect(upcoming.json().items[1].guest).toEqual({
      name: 'Будущий гость',
      phone: '+79991234567',
      email: null,
      comment: null,
      topic: null,
    })
    expect(past.statusCode).toBe(200)
    expect(past.json().items.map((item: { id: string }) => item.id)).toEqual([
      '00000000-0000-4000-8000-000000000103',
      '00000000-0000-4000-8000-000000000104',
    ])
  })

  it('возвращает стабильные порции по 20 и отклоняет повреждённый или несовместимый курсор', async () => {
    const firstStart = Date.parse('2027-01-16T00:00:00.000Z')
    for (let index = 0; index < 21; index += 1) {
      const startAt = new Date(firstStart + index * 30 * 60_000).toISOString()
      const endAt = new Date(
        firstStart + (index + 1) * 30 * 60_000,
      ).toISOString()
      insertBooking({
        id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
        startAt,
        endAt,
        name: `Гость ${index + 1}`,
      })
    }

    const firstPage = await app.inject({
      method: 'GET',
      url: '/api/owner/bookings?view=upcoming',
      headers: { cookie },
    })

    expect(firstPage.statusCode).toBe(200)
    expect(firstPage.json().items).toHaveLength(20)
    expect(firstPage.json().items[0].guest.name).toBe('Гость 1')
    expect(firstPage.json().items[19].guest.name).toBe('Гость 20')
    expect(firstPage.json().nextCursor).toEqual(expect.any(String))

    insertBooking({
      id: '00000000-0000-4000-8000-000000000022',
      startAt: '2027-01-16T09:45:00.000Z',
      endAt: '2027-01-16T10:15:00.000Z',
      name: 'Добавленный между порциями',
    })

    const secondPage = await app.inject({
      method: 'GET',
      url: `/api/owner/bookings?view=upcoming&cursor=${encodeURIComponent(firstPage.json().nextCursor)}`,
      headers: { cookie },
    })
    expect(secondPage.statusCode).toBe(200)
    expect(secondPage.json().items).toHaveLength(2)
    expect(
      secondPage
        .json()
        .items.map((item: { guest: { name: string } }) => item.guest.name),
    ).toEqual(['Добавленный между порциями', 'Гость 21'])
    expect(secondPage.json().nextCursor).toBeNull()
    const selectedIds = [
      ...firstPage.json().items,
      ...secondPage.json().items,
    ].map((item: { id: string }) => item.id)
    expect(new Set(selectedIds).size).toBe(22)

    const incompatible = await app.inject({
      method: 'GET',
      url: `/api/owner/bookings?view=past&cursor=${encodeURIComponent(firstPage.json().nextCursor)}`,
      headers: { cookie },
    })
    expect(incompatible.statusCode).toBe(422)
    expect(incompatible.json().error.code).toBe('INVALID_CURSOR')

    const corrupted = await app.inject({
      method: 'GET',
      url: `/api/owner/bookings?view=upcoming&cursor=${encodeURIComponent(`${firstPage.json().nextCursor}!`)}`,
      headers: { cookie },
    })
    expect(corrupted.statusCode).toBe(422)
    expect(corrupted.json().error.code).toBe('INVALID_CURSOR')

    const invalidView = await app.inject({
      method: 'GET',
      url: '/api/owner/bookings?view=invalid',
      headers: { cookie },
    })
    expect(invalidView.statusCode).toBe(400)
    expect(invalidView.json().error.code).toBe('INVALID_REQUEST')
  })
})
