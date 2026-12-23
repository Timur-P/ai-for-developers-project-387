import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { runWriterTransaction } from './writer.js'

interface UnavailabilityPeriodInput {
  startAt: string
  endAt: string
}

interface UnavailabilityPeriod extends UnavailabilityPeriodInput {
  id: string
}

export interface AvailabilityInput {
  timeZone: string
  weeklyWorkingHours: {
    weekday: number
    startMinute: number
    endMinute: number
  }[]
  unavailabilityPeriods: UnavailabilityPeriodInput[]
}

export interface Availability {
  timeZone: string
  weeklyWorkingHours: {
    id: string
    weekday: number
    startMinute: number
    endMinute: number
  }[]
  unavailabilityPeriods: UnavailabilityPeriod[]
}

interface WeeklyWorkingHoursRow {
  id: string
  weekday: number
  start_minute: number
  end_minute: number
}

interface UnavailabilityPeriodRow {
  id: string
  starts_at: number
  ends_at: number
}

export function readAvailability(database: DatabaseSync): Availability {
  const settings = database
    .prepare('SELECT time_zone FROM owner_settings WHERE id = 1')
    .get() as { time_zone: string }
  const weeklyWorkingHours = database
    .prepare(
      `SELECT id, weekday, start_minute, end_minute
       FROM weekly_working_hours
       ORDER BY weekday, start_minute, end_minute, id`,
    )
    .all() as unknown as WeeklyWorkingHoursRow[]

  const unavailabilityPeriods = database
    .prepare(
      `SELECT id, starts_at, ends_at
       FROM unavailability_periods
       ORDER BY starts_at, ends_at, id`,
    )
    .all() as unknown as UnavailabilityPeriodRow[]

  return {
    timeZone: settings.time_zone,
    weeklyWorkingHours: weeklyWorkingHours.map((interval) => ({
      id: interval.id,
      weekday: interval.weekday,
      startMinute: interval.start_minute,
      endMinute: interval.end_minute,
    })),
    unavailabilityPeriods: unavailabilityPeriods.map((period) => ({
      id: period.id,
      startAt: new Date(period.starts_at).toISOString(),
      endAt: new Date(period.ends_at).toISOString(),
    })),
  }
}

export interface AvailabilityFieldError {
  field: string
  message: string
}

export function validateAvailability(input: AvailabilityInput) {
  const fieldErrors: AvailabilityFieldError[] = []
  if (!/^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)*$/.test(input.timeZone)) {
    fieldErrors.push({
      field: 'timeZone',
      message: 'Выберите существующий часовой пояс IANA',
    })
  } else {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: input.timeZone }).format(0)
    } catch {
      fieldErrors.push({
        field: 'timeZone',
        message: 'Выберите существующий часовой пояс IANA',
      })
    }
  }

  input.weeklyWorkingHours.forEach((interval, index) => {
    if (interval.startMinute >= interval.endMinute) {
      fieldErrors.push({
        field: `weeklyWorkingHours.${index}.endMinute`,
        message: 'Начало должно быть раньше окончания',
      })
    }
  })

  for (let index = 0; index < input.weeklyWorkingHours.length; index += 1) {
    const interval = input.weeklyWorkingHours[index]
    for (
      let otherIndex = index + 1;
      otherIndex < input.weeklyWorkingHours.length;
      otherIndex += 1
    ) {
      const other = input.weeklyWorkingHours[otherIndex]
      if (
        interval.weekday === other.weekday &&
        interval.startMinute < other.endMinute &&
        other.startMinute < interval.endMinute
      ) {
        const message = 'Рабочие интервалы одного дня не должны пересекаться'
        fieldErrors.push({
          field: `weeklyWorkingHours.${index}`,
          message,
        })
        fieldErrors.push({
          field: `weeklyWorkingHours.${otherIndex}`,
          message,
        })
      }
    }
  }

  input.unavailabilityPeriods.forEach((period, index) => {
    const startAt = parseUtcDateTime(period.startAt)
    const endAt = parseUtcDateTime(period.endAt)
    if (startAt === undefined) {
      fieldErrors.push({
        field: `unavailabilityPeriods.${index}.startAt`,
        message: 'Укажите момент в UTC в формате RFC 3339 с миллисекундами',
      })
    }
    if (endAt === undefined) {
      fieldErrors.push({
        field: `unavailabilityPeriods.${index}.endAt`,
        message: 'Укажите момент в UTC в формате RFC 3339 с миллисекундами',
      })
    }
    if (startAt !== undefined && endAt !== undefined && startAt >= endAt) {
      fieldErrors.push({
        field: `unavailabilityPeriods.${index}.endAt`,
        message: 'Начало должно быть раньше окончания в UTC',
      })
    }
  })

  return fieldErrors
}

function parseUtcDateTime(value: string) {
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp)) return undefined
  return new Date(timestamp).toISOString() === value ? timestamp : undefined
}

export function replaceAvailability(
  database: DatabaseSync,
  input: AvailabilityInput,
  now = Date.now(),
) {
  return runWriterTransaction(database, () => {
    database
      .prepare(
        'UPDATE owner_settings SET time_zone = ?, updated_at = ? WHERE id = 1',
      )
      .run(input.timeZone, now)
    database.prepare('DELETE FROM weekly_working_hours').run()
    const insert = database.prepare(
      `INSERT INTO weekly_working_hours (
        id, weekday, start_minute, end_minute
      ) VALUES (?, ?, ?, ?)`,
    )
    for (const interval of input.weeklyWorkingHours) {
      insert.run(
        randomUUID(),
        interval.weekday,
        interval.startMinute,
        interval.endMinute,
      )
    }
    database.prepare('DELETE FROM unavailability_periods').run()
    const insertPeriod = database.prepare(
      `INSERT INTO unavailability_periods (id, starts_at, ends_at)
       VALUES (?, ?, ?)`,
    )
    for (const period of input.unavailabilityPeriods) {
      insertPeriod.run(
        randomUUID(),
        Date.parse(period.startAt),
        Date.parse(period.endAt),
      )
    }
    return readAvailability(database)
  })
}
