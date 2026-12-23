import type { AvailabilityInput } from './availability.js'
import {
  addCalendarDays,
  localTimeCandidates,
  weekday,
  zonedParts,
} from './zonedTime.js'

interface Interval {
  startAt: string
  endAt: string
}

interface NumericInterval {
  start: number
  end: number
}

export interface SlotCalculationInput {
  now: number
  durationMinutes: number
  guestTimeZone: string
  availability: AvailabilityInput
  bookings: Interval[]
}

export interface AvailableSlots {
  timeZone: string
  window: Interval
  days: { date: string; slots: Interval[] }[]
}

const gridMinutes = 15
const notificationMilliseconds = 60 * 60 * 1000

export function calculateAvailableSlots({
  now,
  durationMinutes,
  guestTimeZone,
  availability,
  bookings,
}: SlotCalculationInput): AvailableSlots {
  const ownerTimeZone = availability.timeZone
  const currentDate = zonedParts(now, ownerTimeZone).date
  const windowStart = localTimeCandidates(currentDate, 0, ownerTimeZone)[0]
  const finalDate = addCalendarDays(currentDate, 14)
  const windowEnd = localTimeCandidates(finalDate, 0, ownerTimeZone).at(-1)
  if (windowStart === undefined || windowEnd === undefined) {
    throw new Error('Unable to resolve availability window')
  }

  const workingIntervals: NumericInterval[] = []
  for (let day = 0; day < 14; day += 1) {
    const date = addCalendarDays(currentDate, day)
    for (const interval of availability.weeklyWorkingHours) {
      if (interval.weekday !== weekday(date)) continue
      const start = localTimeCandidates(
        date,
        interval.startMinute,
        ownerTimeZone,
      )[0]
      const end = localTimeCandidates(
        date,
        interval.endMinute,
        ownerTimeZone,
      ).at(-1)
      if (start !== undefined && end !== undefined && start < end) {
        workingIntervals.push({ start, end })
      }
    }
  }
  const availableIntervals = subtractBusyIntervals(
    mergeIntervals(workingIntervals),
    mergeIntervals(
      [...availability.unavailabilityPeriods, ...bookings].map((interval) => ({
        start: Date.parse(interval.startAt),
        end: Date.parse(interval.endAt),
      })),
    ),
  )
  const earliestStart = now + notificationMilliseconds
  const durationMilliseconds = durationMinutes * 60_000
  const slotsByUtc = new Map<number, Interval>()

  for (let day = 0; day < 14; day += 1) {
    const date = addCalendarDays(currentDate, day)
    for (let minute = 0; minute < 1440; minute += gridMinutes) {
      for (const start of localTimeCandidates(date, minute, ownerTimeZone)) {
        const end = start + durationMilliseconds
        if (start < earliestStart || start < windowStart || end > windowEnd) {
          continue
        }
        if (
          availableIntervals.some(
            (interval) => interval.start <= start && end <= interval.end,
          )
        ) {
          slotsByUtc.set(start, {
            startAt: new Date(start).toISOString(),
            endAt: new Date(end).toISOString(),
          })
        }
      }
    }
  }

  const days: AvailableSlots['days'] = []
  for (const slot of [...slotsByUtc.values()].sort((left, right) =>
    left.startAt.localeCompare(right.startAt),
  )) {
    const date = zonedParts(Date.parse(slot.startAt), guestTimeZone).date
    const lastDay = days.at(-1)
    if (lastDay?.date === date) {
      lastDay.slots.push(slot)
    } else {
      days.push({ date, slots: [slot] })
    }
  }

  return {
    timeZone: guestTimeZone,
    window: {
      startAt: new Date(windowStart).toISOString(),
      endAt: new Date(windowEnd).toISOString(),
    },
    days,
  }
}

function subtractBusyIntervals(
  available: NumericInterval[],
  busy: NumericInterval[],
) {
  const result: NumericInterval[] = []
  for (const interval of available) {
    let cursor = interval.start
    for (const blocked of busy) {
      if (blocked.end <= cursor) continue
      if (blocked.start >= interval.end) break
      if (blocked.start > cursor) {
        result.push({
          start: cursor,
          end: Math.min(blocked.start, interval.end),
        })
      }
      cursor = Math.max(cursor, blocked.end)
      if (cursor >= interval.end) break
    }
    if (cursor < interval.end) {
      result.push({ start: cursor, end: interval.end })
    }
  }
  return result
}

function mergeIntervals(intervals: NumericInterval[]) {
  const sorted = [...intervals].sort((left, right) => left.start - right.start)
  const merged: NumericInterval[] = []
  for (const interval of sorted) {
    const previous = merged.at(-1)
    if (previous && interval.start <= previous.end) {
      previous.end = Math.max(previous.end, interval.end)
    } else {
      merged.push({ ...interval })
    }
  }
  return merged
}
