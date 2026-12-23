import { findLocalTimestampCandidates } from '../../shared/zonedTimeCandidates.mjs'

export interface ZonedDateTimeCandidate {
  utc: string
  offsetMinutes: number
}

interface ZonedParts {
  date: string
  time: string
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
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

function zonedParts(timestamp: number, timeZone: string): ZonedParts {
  const values: Record<string, number> = {}
  for (const part of formatter(timeZone).formatToParts(new Date(timestamp))) {
    if (part.type !== 'literal') values[part.type] = Number(part.value)
  }
  return {
    date: `${String(values.year).padStart(4, '0')}-${String(values.month).padStart(2, '0')}-${String(values.day).padStart(2, '0')}`,
    time: `${String(values.hour).padStart(2, '0')}:${String(values.minute).padStart(2, '0')}`,
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour,
    minute: values.minute,
    second: values.second,
  }
}

function offsetAt(timestamp: number, timeZone: string) {
  const parts = zonedParts(timestamp, timeZone)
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

function parseLocal(date: string, time: string) {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(time)
  if (!dateMatch || !timeMatch) return undefined
  const values = [...dateMatch.slice(1), ...timeMatch.slice(1)].map(Number)
  const [year, month, day, hour, minute] = values
  if (hour > 23 || minute > 59) return undefined
  const timestamp = Date.UTC(year, month - 1, day, hour, minute)
  const parsed = new Date(timestamp)
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return undefined
  }
  return timestamp
}

export function zonedDateTimeCandidates(
  date: string,
  time: string,
  timeZone: string,
): ZonedDateTimeCandidate[] {
  const localAsUtc = parseLocal(date, time)
  if (localAsUtc === undefined) return []
  return findLocalTimestampCandidates(
    localAsUtc,
    timeZone,
    offsetAt,
    zonedParts,
    (parts) => parts.date === date && parts.time === time,
  ).map(({ timestamp, offsetMinutes }) => ({
    utc: new Date(timestamp).toISOString(),
    offsetMinutes,
  }))
}

export function utcToZonedDateTime(utc: string, timeZone: string) {
  const timestamp = Date.parse(utc)
  const parts = zonedParts(timestamp, timeZone)
  return {
    date: parts.date,
    time: parts.time,
    offsetMinutes: offsetAt(timestamp, timeZone),
  }
}

export function formatUtcOffset(offsetMinutes: number) {
  const sign = offsetMinutes < 0 ? '-' : '+'
  const absolute = Math.abs(offsetMinutes)
  return `UTC${sign}${String(Math.floor(absolute / 60)).padStart(2, '0')}:${String(absolute % 60).padStart(2, '0')}`
}
