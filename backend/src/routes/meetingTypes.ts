import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import { readAvailability, type AvailabilityInput } from '../availability.js'
import { readBookingIntervals } from '../bookingAvailability.js'
import { calculateAvailableSlots } from '../slots.js'

interface MeetingTypeRow {
  id: string
  name: string
  description: string
  duration_minutes: number
  status: 'active' | 'archived'
  created_at: number
}

interface MeetingTypeContext {
  database: DatabaseSync
  now: () => number
}

function toPublicMeetingType(
  meetingType: MeetingTypeRow,
  availability: AvailabilityInput,
  bookings: { startAt: string; endAt: string }[],
  now: number,
) {
  const slots = calculateAvailableSlots({
    now,
    durationMinutes: meetingType.duration_minutes,
    guestTimeZone: availability.timeZone,
    availability,
    bookings,
  })
  return {
    id: meetingType.id,
    name: meetingType.name,
    description: meetingType.description,
    durationMinutes: meetingType.duration_minutes,
    createdAt: new Date(meetingType.created_at).toISOString(),
    hasAvailableSlots: slots.days.length > 0,
  }
}

export async function meetingTypeRoutes(
  app: FastifyInstance,
  { database, now }: MeetingTypeContext,
) {
  app.get(
    '/api/meeting-types',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: {},
          additionalProperties: false,
        },
      },
    },
    async () => {
      const meetingTypes = database
        .prepare(
          `SELECT id, name, description, duration_minutes, status, created_at
           FROM meeting_types
           WHERE status = 'active'
           ORDER BY created_at, id`,
        )
        .all() as unknown as MeetingTypeRow[]
      const availability = readAvailability(database)
      const bookings = readBookingIntervals(database)
      const timestamp = now()

      return {
        items: meetingTypes.map((meetingType) =>
          toPublicMeetingType(meetingType, availability, bookings, timestamp),
        ),
      }
    },
  )

  app.get(
    '/api/meeting-types/:meetingTypeId',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: {},
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const { meetingTypeId } = request.params as { meetingTypeId: string }
      const meetingType = database
        .prepare(
          `SELECT id, name, description, duration_minutes, status, created_at
           FROM meeting_types WHERE id = ?`,
        )
        .get(meetingTypeId) as MeetingTypeRow | undefined
      if (!meetingType) {
        reply.code(404).send({
          error: {
            code: 'MEETING_TYPE_NOT_FOUND',
            message: 'Тип встречи не найден',
          },
        })
        return
      }
      if (meetingType.status === 'archived') {
        reply.code(409).send({
          error: {
            code: 'MEETING_TYPE_UNAVAILABLE',
            message: 'Этот тип встречи больше недоступен для записи',
          },
        })
        return
      }
      return toPublicMeetingType(
        meetingType,
        readAvailability(database),
        readBookingIntervals(database),
        now(),
      )
    },
  )

  app.get(
    '/api/meeting-types/:meetingTypeId/slots',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: { timeZone: { type: 'string', minLength: 1 } },
          required: ['timeZone'],
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const { meetingTypeId } = request.params as { meetingTypeId: string }
      const { timeZone } = request.query as { timeZone: string }
      const meetingType = database
        .prepare(
          `SELECT id, name, description, duration_minutes, status, created_at
           FROM meeting_types WHERE id = ?`,
        )
        .get(meetingTypeId) as MeetingTypeRow | undefined
      if (!meetingType) {
        reply.code(404).send({
          error: {
            code: 'MEETING_TYPE_NOT_FOUND',
            message: 'Тип встречи не найден',
          },
        })
        return
      }
      if (meetingType.status === 'archived') {
        reply.code(409).send({
          error: {
            code: 'MEETING_TYPE_UNAVAILABLE',
            message: 'Этот тип встречи больше недоступен для записи',
          },
        })
        return
      }
      if (!isValidTimeZone(timeZone)) {
        reply.code(422).send({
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
        return
      }
      return calculateAvailableSlots({
        now: now(),
        durationMinutes: meetingType.duration_minutes,
        guestTimeZone: timeZone,
        availability: readAvailability(database),
        bookings: readBookingIntervals(database),
      })
    },
  )
}

function isValidTimeZone(timeZone: string) {
  if (!/^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)*$/.test(timeZone)) {
    return false
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(0)
    return true
  } catch {
    return false
  }
}
