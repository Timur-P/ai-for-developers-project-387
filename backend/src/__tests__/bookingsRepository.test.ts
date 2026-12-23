import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { replaceAvailability } from '../availability.js'
import { createBooking, createBookingWithRetry } from '../bookings.js'
import { openDatabase } from '../database.js'

const meetingTypeId = '00000000-0000-4000-8000-000000000001'
const now = Date.parse('2027-01-01T08:00:00.000Z')
const request = {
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
let database: DatabaseSync

beforeEach(async () => {
  testDirectory = await mkdtemp(path.join(tmpdir(), 'call-calendar-'))
  database = openDatabase(path.join(testDirectory, 'calendar.sqlite'))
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
})

afterEach(async () => {
  database.close()
  await rm(testDirectory, { recursive: true, force: true })
})

describe('Booking repository', () => {
  it('атомарно сохраняет снимок, нормализованного гостя, ключ и SHA-256 первого токена', () => {
    const result = createBooking(database, request, 'booking-key-1', now)

    expect(result).toEqual({
      kind: 'created',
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
    expect(result.kind).toBe('created')
    if (result.kind !== 'created') return
    expect(result.confirmationToken).toHaveLength(43)
    expect(
      database.prepare('SELECT COUNT(*) AS count FROM bookings').get(),
    ).toEqual({ count: 1 })
    expect(
      database
        .prepare(
          `SELECT meeting_type_name, meeting_type_description, duration_minutes,
                  guest_name, guest_phone, guest_email, guest_comment
           FROM bookings`,
        )
        .get(),
    ).toEqual({
      meeting_type_name: 'Знакомство',
      meeting_type_description: 'Обсудим задачу.',
      duration_minutes: 30,
      guest_name: 'Ада Лавлейс',
      guest_phone: '+79991234567',
      guest_email: null,
      guest_comment: null,
    })
    expect(
      database.prepare('SELECT operation, key FROM idempotency_records').get(),
    ).toEqual({ operation: 'createBooking', key: 'booking-key-1' })
    expect(
      database.prepare('SELECT token_hash FROM confirmation_tokens').get(),
    ).toEqual({
      token_hash: createHash('sha256')
        .update(result.confirmationToken)
        .digest('hex'),
    })
  })

  it('разрешает 11:00 после 10:00–11:00 и откатывает пересекающуюся попытку 10:30 без частичных строк', () => {
    database
      .prepare(
        `INSERT INTO bookings (
          id, meeting_type_id, meeting_type_name, meeting_type_description,
          duration_minutes, guest_name, guest_phone, starts_at, ends_at,
          created_at, status
        ) VALUES (?, ?, ?, ?, 60, ?, ?, ?, ?, ?, 'confirmed')`,
      )
      .run(
        '00000000-0000-4000-8000-000000000101',
        meetingTypeId,
        'Знакомство',
        'Обсудим задачу.',
        'Предыдущий гость',
        '+79990000000',
        Date.parse('2027-01-01T10:00:00.000Z'),
        Date.parse('2027-01-01T11:00:00.000Z'),
        now,
      )

    const adjacent = createBooking(
      database,
      { ...request, startAt: '2027-01-01T11:00:00.000Z' },
      'adjacent-key',
      now,
    )
    expect(adjacent.kind).toBe('created')

    let conflict: unknown
    try {
      createBooking(
        database,
        { ...request, startAt: '2027-01-01T10:30:00.000Z' },
        'conflict-key',
        now,
      )
    } catch (error) {
      conflict = error
    }
    expect(conflict).toMatchObject({ status: 409, code: 'SLOT_CONFLICT' })
    expect(
      database.prepare('SELECT COUNT(*) AS count FROM bookings').get(),
    ).toEqual({ count: 2 })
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
  })

  it('повторяет исходное бронирование с новым токеном до проверки текущей доступности', () => {
    const first = createBooking(database, request, 'same-key', now)
    database
      .prepare("UPDATE meeting_types SET status = 'archived' WHERE id = ?")
      .run(meetingTypeId)

    const replay = createBooking(
      database,
      {
        ...request,
        guest: { name: 'Ада Лавлейс', phone: '+79991234567', comment: null },
      },
      'same-key',
      now + 60_000,
    )

    expect(replay.kind).toBe('replayed')
    expect(replay.booking).toEqual(first.booking)
    expect(replay.confirmationToken).not.toBe(first.confirmationToken)
    expect(
      database.prepare('SELECT COUNT(*) AS count FROM bookings').get(),
    ).toEqual({ count: 1 })
    expect(
      database
        .prepare('SELECT COUNT(*) AS count FROM idempotency_records')
        .get(),
    ).toEqual({ count: 1 })
    expect(
      database
        .prepare('SELECT COUNT(*) AS count FROM confirmation_tokens')
        .get(),
    ).toEqual({ count: 2 })
  })

  it.each([
    ['2027-01-01T09:10:00.000Z', 422, 'SLOT_INVALID'],
    ['not-a-date', 422, 'SLOT_INVALID'],
    ['2027-01-01T08:30:00.000Z', 409, 'SLOT_UNAVAILABLE'],
    ['2027-01-01T12:00:00.000Z', 409, 'SLOT_UNAVAILABLE'],
    ['2027-01-14T23:45:00.000Z', 409, 'SLOT_UNAVAILABLE'],
  ])('отклоняет %s с %s %s', (startAt, status, code) => {
    let failure: unknown
    try {
      createBooking(
        database,
        { ...request, startAt },
        `invalid-${startAt}`,
        now,
      )
    } catch (error) {
      failure = error
    }
    expect(failure).toMatchObject({ status, code })
  })

  it('откатывает бронирование и ключ при принудительном сбое вставки токена', () => {
    database.exec(`
      CREATE TRIGGER reject_confirmation_token
      BEFORE INSERT ON confirmation_tokens
      BEGIN
        SELECT RAISE(ABORT, 'forced token failure');
      END;
    `)

    expect(() =>
      createBooking(database, request, 'rollback-key', now),
    ).toThrow()
    expect(
      database.prepare('SELECT COUNT(*) AS count FROM bookings').get(),
    ).toEqual({ count: 0 })
    expect(
      database
        .prepare('SELECT COUNT(*) AS count FROM idempotency_records')
        .get(),
    ).toEqual({ count: 0 })
    expect(
      database
        .prepare('SELECT COUNT(*) AS count FROM confirmation_tokens')
        .get(),
    ).toEqual({ count: 0 })
  })

  it('преобразует исчерпанные SQLITE_BUSY повторы в TEMPORARY_UNAVAILABLE', () => {
    database.exec('PRAGMA busy_timeout = 0')
    const blocker = new DatabaseSync(
      path.join(testDirectory, 'calendar.sqlite'),
      {
        enableForeignKeyConstraints: true,
        timeout: 0,
      },
    )
    blocker.exec('BEGIN IMMEDIATE')
    try {
      let failure: unknown
      try {
        createBookingWithRetry(database, request, 'busy-key', now)
      } catch (error) {
        failure = error
      }
      expect(failure).toMatchObject({
        status: 503,
        code: 'TEMPORARY_UNAVAILABLE',
        retryAfter: 1,
      })
    } finally {
      blocker.exec('ROLLBACK')
      blocker.close()
    }
  })
})
