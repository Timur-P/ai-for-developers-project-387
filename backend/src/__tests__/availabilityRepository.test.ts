import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  readAvailability,
  replaceAvailability,
  type AvailabilityInput,
} from '../availability.js'
import { openDatabase } from '../database.js'

let testDirectory: string
let databasePath: string

beforeEach(async () => {
  testDirectory = await mkdtemp(path.join(tmpdir(), 'call-calendar-'))
  databasePath = path.join(testDirectory, 'calendar.sqlite')
})

afterEach(async () => {
  await rm(testDirectory, { recursive: true, force: true })
})

const initial: AvailabilityInput = {
  timeZone: 'Europe/Moscow',
  weeklyWorkingHours: [
    { weekday: 1, startMinute: 540, endMinute: 720 },
    { weekday: 1, startMinute: 780, endMinute: 1080 },
  ],
  unavailabilityPeriods: [
    {
      startAt: '2027-01-01T09:00:00.000Z',
      endAt: '2027-01-01T10:00:00.000Z',
    },
  ],
}

describe('Availability repository', () => {
  it('откатывает зону, расписание и недоступность при сбое полной замены', () => {
    const database = openDatabase(databasePath)
    replaceAvailability(database, initial, 1000)
    const before = readAvailability(database)
    database.exec(`
      CREATE TRIGGER reject_second_unavailability_period
      BEFORE INSERT ON unavailability_periods
      WHEN (SELECT COUNT(*) FROM unavailability_periods) >= 1
      BEGIN
        SELECT RAISE(ABORT, 'forced availability failure');
      END;
    `)

    expect(() =>
      replaceAvailability(
        database,
        {
          timeZone: 'America/New_York',
          weeklyWorkingHours: [
            { weekday: 2, startMinute: 0, endMinute: 600 },
            { weekday: 2, startMinute: 600, endMinute: 1440 },
          ],
          unavailabilityPeriods: [
            {
              startAt: '2027-02-01T09:00:00.000Z',
              endAt: '2027-02-01T10:00:00.000Z',
            },
            {
              startAt: '2027-02-01T09:30:00.000Z',
              endAt: '2027-02-01T11:00:00.000Z',
            },
          ],
        },
        2000,
      ),
    ).toThrow()

    expect(readAvailability(database)).toEqual(before)
    database.close()
  })

  it('ограниченно повторяет busy и сообщает о временной недоступности хранилища', () => {
    const database = openDatabase(databasePath)
    database.exec('PRAGMA busy_timeout = 0')
    const blocker = new DatabaseSync(databasePath, {
      enableForeignKeyConstraints: true,
      timeout: 0,
    })
    blocker.exec('BEGIN IMMEDIATE')

    try {
      expect(() => replaceAvailability(database, initial)).toThrowError(
        expect.objectContaining({
          status: 503,
          code: 'TEMPORARY_UNAVAILABLE',
          retryAfter: 1,
        }),
      )
    } finally {
      blocker.exec('ROLLBACK')
      blocker.close()
      database.close()
    }
  })

  it('не затрагивает существующие бронирования при полной замене', () => {
    const database = openDatabase(databasePath)
    database.exec(`
      INSERT INTO meeting_types (
        id, name, description, duration_minutes, status, created_at
      ) VALUES ('type-1', 'Знакомство', 'Описание', 30, 'active', 0);
      INSERT INTO bookings (
        id, meeting_type_id, meeting_type_name, meeting_type_description,
        duration_minutes, guest_name, guest_phone, starts_at, ends_at,
        created_at, status
      ) VALUES (
        'booking-1', 'type-1', 'Знакомство', 'Описание', 30,
        'Гость', '+79991234567', 1799990000000, 1799993600000, 0, 'confirmed'
      );
    `)

    replaceAvailability(database, initial)

    expect(
      database.prepare('SELECT id, starts_at, ends_at FROM bookings').all(),
    ).toEqual([
      {
        id: 'booking-1',
        starts_at: 1799990000000,
        ends_at: 1799993600000,
      },
    ])
    database.close()
  })
})
