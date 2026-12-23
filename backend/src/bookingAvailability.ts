import type { DatabaseSync } from 'node:sqlite'

interface BookingIntervalRow {
  starts_at: number
  ends_at: number
}

export function readBookingIntervals(database: DatabaseSync) {
  const rows = database
    .prepare(
      `SELECT starts_at, ends_at FROM bookings
       ORDER BY starts_at, ends_at`,
    )
    .all() as unknown as BookingIntervalRow[]
  return rows.map((row) => ({
    startAt: new Date(row.starts_at).toISOString(),
    endAt: new Date(row.ends_at).toISOString(),
  }))
}
