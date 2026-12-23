import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import {
  decodeOwnerBookingCursor,
  encodeOwnerBookingCursor,
  InvalidOwnerBookingCursor,
  type OwnerBookingView,
} from '../ownerBookingCursor.js'

interface OwnerBookingRoutesContext {
  database: DatabaseSync
  now: () => number
}

interface OwnerBookingRow {
  id: string
  meeting_type_id: string
  meeting_type_status: 'active' | 'archived'
  meeting_type_name: string
  meeting_type_description: string
  duration_minutes: number
  guest_name: string
  guest_phone: string
  guest_email: string | null
  guest_comment: string | null
  guest_topic: string | null
  starts_at: number
  ends_at: number
  created_at: number
  status: 'confirmed'
}

function toOwnerBooking(row: OwnerBookingRow) {
  return {
    id: row.id,
    meetingType: {
      id: row.meeting_type_id,
      status: row.meeting_type_status,
    },
    meetingTypeSnapshot: {
      name: row.meeting_type_name,
      description: row.meeting_type_description,
      durationMinutes: row.duration_minutes,
    },
    guest: {
      name: row.guest_name,
      phone: row.guest_phone,
      email: row.guest_email,
      comment: row.guest_comment,
      topic: row.guest_topic,
    },
    startAt: new Date(row.starts_at).toISOString(),
    endAt: new Date(row.ends_at).toISOString(),
    createdAt: new Date(row.created_at).toISOString(),
    status: row.status,
  }
}

export async function ownerBookingRoutes(
  app: FastifyInstance,
  { database, now }: OwnerBookingRoutesContext,
) {
  app.get(
    '/api/owner/bookings',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: {
            view: { type: 'string', enum: ['upcoming', 'past'] },
            cursor: { type: 'string', minLength: 1, maxLength: 2048 },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const query = request.query as {
        view?: OwnerBookingView
        cursor?: string
      }
      const view = query.view ?? 'upcoming'
      const comparison = view === 'upcoming' ? '>' : '<='
      const direction = view === 'upcoming' ? 'ASC' : 'DESC'
      const cursorComparison = view === 'upcoming' ? '>' : '<'
      let cursor
      try {
        cursor = query.cursor
          ? decodeOwnerBookingCursor(query.cursor, view)
          : undefined
      } catch (error) {
        if (!(error instanceof InvalidOwnerBookingCursor)) throw error
        reply.code(422)
        return {
          error: {
            code: 'INVALID_CURSOR',
            message: 'Некорректный курсор списка встреч',
          },
        }
      }
      const rows = database
        .prepare(
          `SELECT b.*, m.status AS meeting_type_status
           FROM bookings b
           JOIN meeting_types m ON m.id = b.meeting_type_id
           WHERE b.ends_at ${comparison} ?
           ${
             cursor
               ? `AND (b.starts_at ${cursorComparison} ? OR (b.starts_at = ? AND b.id ${cursorComparison} ?))`
               : ''
           }
           ORDER BY b.starts_at ${direction}, b.id ${direction}
           LIMIT 21`,
        )
        .all(
          ...(cursor
            ? [now(), cursor.startAt, cursor.startAt, cursor.id]
            : [now()]),
        ) as unknown as OwnerBookingRow[]
      const items = rows.slice(0, 20)
      const last = items.at(-1)
      return {
        items: items.map(toOwnerBooking),
        nextCursor:
          rows.length > 20 && last
            ? encodeOwnerBookingCursor({
                view,
                startAt: last.starts_at,
                id: last.id,
              })
            : null,
      }
    },
  )
}
