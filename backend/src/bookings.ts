import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import {
  createBookingRequestHash,
  type CreateBookingRequest,
} from './bookingRequest.js'
import { normalizeGuest } from './guest.js'
import { readAvailability } from './availability.js'
import { calculateAvailableSlots } from './slots.js'
import { zonedParts } from './zonedTime.js'
import { runWriterTransaction } from './writer.js'

interface MeetingTypeRow {
  id: string
  name: string
  description: string
  duration_minutes: number
  status: 'active' | 'archived'
}

export class BookingError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fieldErrors?: { field: string; message: string }[],
    public readonly retryAfter?: number,
  ) {
    super(message)
  }
}

export function createBooking(
  database: DatabaseSync,
  request: CreateBookingRequest,
  idempotencyKey: string,
  now: number,
) {
  const normalized = normalizeGuest(request.guest)
  if (normalized.fieldErrors.length > 0) {
    throw new BookingError(
      422,
      'VALIDATION_ERROR',
      'Проверьте данные гостя',
      normalized.fieldErrors,
    )
  }
  const requestHash = createBookingRequestHash(request)
  const token = randomBytes(32).toString('base64url')
  const tokenHash = createHash('sha256').update(token).digest('hex')

  return runWriterTransaction(database, () => {
    const existing = database
      .prepare(
        `SELECT r.request_hash, r.booking_id, b.meeting_type_name,
                b.meeting_type_description, b.duration_minutes,
                b.starts_at, b.ends_at
         FROM idempotency_records r
         JOIN bookings b ON b.id = r.booking_id
         WHERE r.operation = 'createBooking' AND r.key = ?`,
      )
      .get(idempotencyKey) as
      | {
          request_hash: string
          booking_id: string
          meeting_type_name: string
          meeting_type_description: string
          duration_minutes: number
          starts_at: number
          ends_at: number
        }
      | undefined
    if (existing) {
      if (existing.request_hash !== requestHash) {
        throw new BookingError(
          409,
          'IDEMPOTENCY_KEY_CONFLICT',
          'Ключ идемпотентности уже использован для другого запроса',
        )
      }
      database
        .prepare(
          `INSERT INTO confirmation_tokens (token_hash, booking_id, created_at)
           VALUES (?, ?, ?)`,
        )
        .run(tokenHash, existing.booking_id, now)
      return {
        kind: 'replayed' as const,
        booking: {
          meetingType: {
            name: existing.meeting_type_name,
            description: existing.meeting_type_description,
            durationMinutes: existing.duration_minutes,
          },
          startAt: new Date(existing.starts_at).toISOString(),
          endAt: new Date(existing.ends_at).toISOString(),
          status: 'confirmed' as const,
        },
        confirmationToken: token,
      }
    }

    const meetingType = database
      .prepare(
        `SELECT id, name, description, duration_minutes, status
         FROM meeting_types WHERE id = ?`,
      )
      .get(request.meetingTypeId) as MeetingTypeRow | undefined
    if (!meetingType) {
      throw new BookingError(
        404,
        'MEETING_TYPE_NOT_FOUND',
        'Тип встречи не найден',
      )
    }
    if (meetingType.status !== 'active') {
      throw new BookingError(
        409,
        'MEETING_TYPE_UNAVAILABLE',
        'Этот тип встречи больше недоступен для записи',
      )
    }
    if (meetingType.duration_minutes !== request.expectedDurationMinutes) {
      throw new BookingError(
        409,
        'MEETING_TYPE_CHANGED',
        'Длительность выбранного типа встречи изменилась',
      )
    }

    const bookingId = randomUUID()
    const startsAt = Date.parse(request.startAt)
    const endsAt = startsAt + meetingType.duration_minutes * 60_000
    const availability = readAvailability(database)
    const localStart = Number.isFinite(startsAt)
      ? zonedParts(startsAt, availability.timeZone)
      : undefined
    if (
      !Number.isFinite(startsAt) ||
      new Date(startsAt).toISOString() !== request.startAt ||
      startsAt % 60_000 !== 0 ||
      localStart === undefined ||
      (localStart.hour * 60 + localStart.minute) % 15 !== 0
    ) {
      throw new BookingError(
        422,
        'SLOT_INVALID',
        'Выберите время на 15-минутной сетке в формате UTC',
      )
    }
    const availableSlots = calculateAvailableSlots({
      now,
      durationMinutes: meetingType.duration_minutes,
      guestTimeZone: availability.timeZone,
      availability,
      bookings: [],
    })
    const isAvailable = availableSlots.days.some((day) =>
      day.slots.some((slot) => slot.startAt === request.startAt),
    )
    if (!isAvailable) {
      throw new BookingError(
        409,
        'SLOT_UNAVAILABLE',
        'Выбранное время больше недоступно. Выберите другое',
      )
    }
    const overlap = database
      .prepare(
        `SELECT 1 FROM bookings
         WHERE starts_at < ? AND ends_at > ?
         LIMIT 1`,
      )
      .get(endsAt, startsAt)
    if (overlap) {
      throw new BookingError(
        409,
        'SLOT_CONFLICT',
        'Выбранное время больше недоступно. Выберите другое',
      )
    }
    database
      .prepare(
        `INSERT INTO bookings (
          id, meeting_type_id, meeting_type_name, meeting_type_description,
          duration_minutes, guest_name, guest_phone, guest_email, guest_comment,
          guest_topic, starts_at, ends_at, created_at, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed')`,
      )
      .run(
        bookingId,
        meetingType.id,
        meetingType.name,
        meetingType.description,
        meetingType.duration_minutes,
        normalized.value.name,
        normalized.value.phone,
        normalized.value.email,
        normalized.value.comment,
        normalized.value.topic,
        startsAt,
        endsAt,
        now,
      )
    database
      .prepare(
        `INSERT INTO idempotency_records (
          operation, key, request_hash, booking_id, created_at
        ) VALUES ('createBooking', ?, ?, ?, ?)`,
      )
      .run(idempotencyKey, requestHash, bookingId, now)
    database
      .prepare(
        `INSERT INTO confirmation_tokens (token_hash, booking_id, created_at)
         VALUES (?, ?, ?)`,
      )
      .run(tokenHash, bookingId, now)
    return {
      kind: 'created' as const,
      booking: {
        meetingType: {
          name: meetingType.name,
          description: meetingType.description,
          durationMinutes: meetingType.duration_minutes,
        },
        startAt: new Date(startsAt).toISOString(),
        endAt: new Date(endsAt).toISOString(),
        status: 'confirmed' as const,
      },
      confirmationToken: token,
    }
  })
}

export function getConfirmation(database: DatabaseSync, token: string) {
  const tokenHash = createHash('sha256').update(token).digest('hex')
  const booking = database
    .prepare(
      `SELECT b.meeting_type_name, b.meeting_type_description,
              b.duration_minutes, b.starts_at, b.ends_at
       FROM confirmation_tokens t
       JOIN bookings b ON b.id = t.booking_id
       WHERE t.token_hash = ?`,
    )
    .get(tokenHash) as
    | {
        meeting_type_name: string
        meeting_type_description: string
        duration_minutes: number
        starts_at: number
        ends_at: number
      }
    | undefined

  if (!booking) return undefined
  return {
    meetingType: {
      name: booking.meeting_type_name,
      description: booking.meeting_type_description,
      durationMinutes: booking.duration_minutes,
    },
    startAt: new Date(booking.starts_at).toISOString(),
    endAt: new Date(booking.ends_at).toISOString(),
    status: 'confirmed' as const,
  }
}

export function createBookingWithRetry(
  database: DatabaseSync,
  request: CreateBookingRequest,
  idempotencyKey: string,
  now: number,
) {
  return createBooking(database, request, idempotencyKey, now)
}
