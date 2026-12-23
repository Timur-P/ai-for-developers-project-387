import { findLocalTimestampCandidates } from '../../shared/zonedTimeCandidates.mjs'

export interface ZonedParts {
  date: string
  hour: number
  minute: number
}

const formatters = new Map<string, Intl.DateTimeFormat>()

function formatter(timeZone: string) {
  const existing = formatters.get(timeZone)
  if (existing) return existing
  const created = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
  formatters.set(timeZone, created)
  return created
}

function partsAt(timestamp: number, timeZone: string) {
  const values: Record<string, number> = {}
  for (const part of formatter(timeZone).formatToParts(new Date(timestamp))) {
    if (part.type !== 'literal') values[part.type] = Number(part.value)
  }
  return {
    date: `${String(values.year).padStart(4, '0')}-${String(values.month).padStart(2, '0')}-${String(values.day).padStart(2, '0')}`,
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour,
    minute: values.minute,
    second: values.second,
  }
}

export function zonedParts(timestamp: number, timeZone: string): ZonedParts {
  const parts = partsAt(timestamp, timeZone)
  return { date: parts.date, hour: parts.hour, minute: parts.minute }
}

function offsetAt(timestamp: number, timeZone: string) {
  const parts = partsAt(timestamp, timeZone)
  const localAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  )
  return (localAsUtc - timestamp) / 60_000
}

export function addCalendarDays(date: string, days: number) {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + days))
    .toISOString()
    .slice(0, 10)
}

export function weekday(date: string) {
  return new Date(`${date}T00:00:00.000Z`).getUTCDay()
}

export function localTimeCandidates(
  date: string,
  minuteOfDay: number,
  timeZone: string,
) {
  const targetDate = minuteOfDay === 1440 ? addCalendarDays(date, 1) : date
  const targetMinute = minuteOfDay === 1440 ? 0 : minuteOfDay
  const hour = Math.floor(targetMinute / 60)
  const minute = targetMinute % 60
  const [year, month, day] = targetDate.split('-').map(Number)
  const localAsUtc = Date.UTC(year, month - 1, day, hour, minute)
  return findLocalTimestampCandidates(
    localAsUtc,
    timeZone,
    offsetAt,
    zonedParts,
    (parts) =>
      parts.date === targetDate &&
      parts.hour === hour &&
      parts.minute === minute,
  ).map(({ timestamp }) => timestamp)
}
