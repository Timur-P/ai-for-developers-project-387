import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'
import { replaceAvailability } from '../availability.js'
import { openDatabase } from '../database.js'

const meetingTypeId = '00000000-0000-4000-8000-000000000001'
const now = Date.parse('2027-01-01T08:00:00.000Z')
let testDirectory: string
let databasePath: string

beforeEach(async () => {
  testDirectory = await mkdtemp(path.join(tmpdir(), 'call-calendar-'))
  databasePath = path.join(testDirectory, 'calendar.sqlite')
})

afterEach(async () => {
  await rm(testDirectory, { recursive: true, force: true })
})

function seedMeetingType(status = 'active') {
  const database = openDatabase(databasePath)
  database
    .prepare(
      `INSERT INTO meeting_types (
        id, name, description, duration_minutes, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      meetingTypeId,
      'Знакомство',
      'Обсудим задачу.',
      30,
      status,
      Date.parse('2026-01-01T00:00:00.000Z'),
    )
  replaceAvailability(database, {
    timeZone: 'UTC',
    weeklyWorkingHours: [{ weekday: 5, startMinute: 540, endMinute: 600 }],
    unavailabilityPeriods: [],
  })
  database.close()
}

describe('GET /api/meeting-types/{meetingTypeId}', () => {
  it('возвращает активный тип с доступностью от общего доменного расчёта', async () => {
    seedMeetingType()
    const app = await buildApp({
      databasePath,
      logger: false,
      now: () => now,
    })

    try {
      const response = await app.inject({
        method: 'GET',
        url: `/api/meeting-types/${meetingTypeId}`,
      })

      expect(response.statusCode).toBe(200)
      expect(response.headers['cache-control']).toBe('no-store')
      expect(response.json()).toEqual({
        id: meetingTypeId,
        name: 'Знакомство',
        description: 'Обсудим задачу.',
        durationMinutes: 30,
        createdAt: '2026-01-01T00:00:00.000Z',
        hasAvailableSlots: true,
      })

      const catalog = await app.inject({
        method: 'GET',
        url: '/api/meeting-types',
      })
      expect(catalog.statusCode).toBe(200)
      expect(catalog.json().items[0].hasAvailableSlots).toBe(true)
    } finally {
      await app.close()
    }
  })
})

describe('GET /api/meeting-types/{meetingTypeId}/slots', () => {
  it('возвращает серверное окно и слоты, сгруппированные по датам гостя', async () => {
    seedMeetingType()
    const app = await buildApp({ databasePath, logger: false, now: () => now })

    try {
      const response = await app.inject({
        method: 'GET',
        url: `/api/meeting-types/${meetingTypeId}/slots?timeZone=Asia%2FKathmandu`,
      })

      expect(response.statusCode).toBe(200)
      expect(response.headers['cache-control']).toBe('no-store')
      expect(response.json()).toEqual({
        timeZone: 'Asia/Kathmandu',
        window: {
          startAt: '2027-01-01T00:00:00.000Z',
          endAt: '2027-01-15T00:00:00.000Z',
        },
        days: [
          {
            date: '2027-01-01',
            slots: [
              {
                startAt: '2027-01-01T09:00:00.000Z',
                endAt: '2027-01-01T09:30:00.000Z',
              },
              {
                startAt: '2027-01-01T09:15:00.000Z',
                endAt: '2027-01-01T09:45:00.000Z',
              },
              {
                startAt: '2027-01-01T09:30:00.000Z',
                endAt: '2027-01-01T10:00:00.000Z',
              },
            ],
          },
          {
            date: '2027-01-08',
            slots: [
              {
                startAt: '2027-01-08T09:00:00.000Z',
                endAt: '2027-01-08T09:30:00.000Z',
              },
              {
                startAt: '2027-01-08T09:15:00.000Z',
                endAt: '2027-01-08T09:45:00.000Z',
              },
              {
                startAt: '2027-01-08T09:30:00.000Z',
                endAt: '2027-01-08T10:00:00.000Z',
              },
            ],
          },
        ],
      })
    } finally {
      await app.close()
    }
  })
})

describe('Ошибки публичных слотов', () => {
  it('отклоняет несуществующую IANA-зону гостя с 422', async () => {
    seedMeetingType()
    const app = await buildApp({ databasePath, logger: false, now: () => now })

    try {
      const response = await app.inject({
        method: 'GET',
        url: `/api/meeting-types/${meetingTypeId}/slots?timeZone=Mars%2FOlympus`,
      })

      expect(response.statusCode).toBe(422)
      expect(response.headers['cache-control']).toBe('no-store')
      expect(response.json()).toEqual({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Проверьте часовой пояс устройства',
          fieldErrors: [
            {
              field: 'timeZone',
              message: 'Выберите существующий часовой пояс IANA',
            },
          ],
        },
      })
    } finally {
      await app.close()
    }
  })
})

describe('Ошибки типа в публичных API', () => {
  it('различает отсутствующий и архивный тип для прямого GET и slots', async () => {
    seedMeetingType('archived')
    const app = await buildApp({ databasePath, logger: false, now: () => now })
    const missingId = '00000000-0000-4000-8000-000000000099'

    try {
      for (const suffix of ['', '/slots?timeZone=UTC']) {
        const missing = await app.inject({
          method: 'GET',
          url: `/api/meeting-types/${missingId}${suffix}`,
        })
        expect(missing.statusCode).toBe(404)
        expect(missing.json().error.code).toBe('MEETING_TYPE_NOT_FOUND')
        expect(missing.headers['cache-control']).toBe('no-store')

        const archived = await app.inject({
          method: 'GET',
          url: `/api/meeting-types/${meetingTypeId}${suffix}`,
        })
        expect(archived.statusCode).toBe(409)
        expect(archived.json().error.code).toBe('MEETING_TYPE_UNAVAILABLE')
        expect(archived.headers['cache-control']).toBe('no-store')
      }
    } finally {
      await app.close()
    }
  })
})

describe('Пустая и занятая доступность в публичных API', () => {
  it('оставляет тип в каталоге без слотов и возвращает days=[]', async () => {
    seedMeetingType()
    const database = openDatabase(databasePath)
    replaceAvailability(database, {
      timeZone: 'UTC',
      weeklyWorkingHours: [],
      unavailabilityPeriods: [],
    })
    database.close()
    const app = await buildApp({ databasePath, logger: false, now: () => now })

    try {
      const catalog = await app.inject({
        method: 'GET',
        url: '/api/meeting-types',
      })
      expect(catalog.statusCode).toBe(200)
      expect(catalog.json().items).toHaveLength(1)
      expect(catalog.json().items[0].hasAvailableSlots).toBe(false)

      const slots = await app.inject({
        method: 'GET',
        url: `/api/meeting-types/${meetingTypeId}/slots?timeZone=UTC`,
      })
      expect(slots.statusCode).toBe(200)
      expect(slots.json().days).toEqual([])
    } finally {
      await app.close()
    }
  })

  it('вычитает строки существующих бронирований из ответа slots', async () => {
    seedMeetingType()
    const database = openDatabase(databasePath)
    database.exec(`
      INSERT INTO bookings (
        id, meeting_type_id, meeting_type_name, meeting_type_description,
        duration_minutes, guest_name, guest_phone, starts_at, ends_at,
        created_at, status
      ) VALUES (
        'booking-1',
        '${meetingTypeId}',
        'Знакомство',
        'Обсудим задачу.',
        30,
        'Гость',
        '+79991234567',
        ${Date.parse('2027-01-01T09:00:00.000Z')},
        ${Date.parse('2027-01-01T09:30:00.000Z')},
        0,
        'confirmed'
      );
    `)
    database.close()
    const app = await buildApp({ databasePath, logger: false, now: () => now })

    try {
      const response = await app.inject({
        method: 'GET',
        url: `/api/meeting-types/${meetingTypeId}/slots?timeZone=UTC`,
      })
      expect(response.statusCode).toBe(200)
      expect(
        response
          .json()
          .days.find((day: { date: string }) => day.date === '2027-01-01')
          ?.slots,
      ).toEqual([
        {
          startAt: '2027-01-01T09:30:00.000Z',
          endAt: '2027-01-01T10:00:00.000Z',
        },
      ])
    } finally {
      await app.close()
    }
  })
})
