import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import {
  BookingError,
  createBookingWithRetry,
  getConfirmation,
} from '../bookings.js'
import type { CreateBookingRequest } from '../bookingRequest.js'

interface BookingRoutesContext {
  database: DatabaseSync
  now: () => number
}

export async function bookingRoutes(
  app: FastifyInstance,
  { database, now }: BookingRoutesContext,
) {
  const attempts = new Map<string, { startedAt: number; count: number }>()

  app.post(
    '/api/bookings',
    {
      schema: {
        headers: {
          type: 'object',
          properties: {
            'idempotency-key': {
              type: 'string',
              pattern: '^[\\x21-\\x7E]{1,255}$',
            },
          },
          required: ['idempotency-key'],
        },
        body: {
          type: 'object',
          properties: {
            meetingTypeId: { type: 'string', format: 'uuid' },
            startAt: { type: 'string', format: 'date-time' },
            expectedDurationMinutes: {
              type: 'integer',
              minimum: 5,
              maximum: 480,
            },
            guest: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                phone: { type: 'string' },
                email: { type: ['string', 'null'] },
                comment: { type: ['string', 'null'] },
                topic: { type: ['string', 'null'] },
              },
              required: ['name', 'phone'],
              additionalProperties: false,
            },
          },
          required: [
            'meetingTypeId',
            'startAt',
            'expectedDurationMinutes',
            'guest',
          ],
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const timestamp = now()
      const previous = attempts.get(request.ip)
      const current =
        previous && timestamp - previous.startedAt < 60_000
          ? previous
          : { startedAt: timestamp, count: 0 }
      if (current.count >= 30) {
        const retryAfter = Math.ceil(
          (current.startedAt + 60_000 - timestamp) / 1000,
        )
        reply.code(429).header('Retry-After', retryAfter)
        return {
          error: {
            code: 'RATE_LIMITED',
            message: 'Слишком много попыток записи. Повторите позже',
          },
        }
      }
      current.count += 1
      attempts.set(request.ip, current)

      try {
        const result = createBookingWithRetry(
          database,
          request.body as CreateBookingRequest,
          request.headers['idempotency-key'] as string,
          timestamp,
        )
        reply.code(result.kind === 'created' ? 201 : 200)
        return {
          booking: result.booking,
          confirmationToken: result.confirmationToken,
        }
      } catch (error) {
        if (!(error instanceof BookingError)) throw error
        reply.code(error.status)
        if (error.retryAfter !== undefined) {
          reply.header('Retry-After', error.retryAfter)
        }
        return {
          error: {
            code: error.code,
            message: error.message,
            ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}),
          },
        }
      }
    },
  )

  app.get('/api/confirmations/:token', async (request, reply) => {
    const { token } = request.params as { token: string }
    const booking = getConfirmation(database, token)
    if (!booking) {
      reply.code(404)
      return {
        error: {
          code: 'CONFIRMATION_NOT_FOUND',
          message: 'Подтверждение записи не найдено',
        },
      }
    }
    return booking
  })
}
