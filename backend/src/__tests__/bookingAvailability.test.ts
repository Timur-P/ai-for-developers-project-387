import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readBookingIntervals } from '../bookingAvailability.js'
import { openDatabase } from '../database.js'

let testDirectory: string

beforeEach(async () => {
  testDirectory = await mkdtemp(path.join(tmpdir(), 'call-calendar-bookings-'))
})

afterEach(async () => {
  await rm(testDirectory, { recursive: true, force: true })
})

describe('Доступность бронирований', () => {
  it('не маскирует отсутствие мигрированной таблицы bookings пустым списком', () => {
    const database = openDatabase(path.join(testDirectory, 'calendar.sqlite'))
    database.exec('DROP TABLE bookings')

    expect(() => readBookingIntervals(database)).toThrow()
    database.close()
  })
})
