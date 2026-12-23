import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import {
  readAvailability,
  replaceAvailability,
  validateAvailability,
  type AvailabilityInput,
} from '../availability.js'

export async function availabilityRoutes(
  app: FastifyInstance,
  database: DatabaseSync,
) {
  app.get('/api/owner/availability', async () => readAvailability(database))

  app.put(
    '/api/owner/availability',
    {
      schema: {
        body: {
          type: 'object',
          properties: {
            timeZone: { type: 'string', minLength: 1 },
            weeklyWorkingHours: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  weekday: { type: 'integer', minimum: 0, maximum: 6 },
                  startMinute: {
                    type: 'integer',
                    minimum: 0,
                    maximum: 1439,
                  },
                  endMinute: { type: 'integer', minimum: 1, maximum: 1440 },
                },
                required: ['weekday', 'startMinute', 'endMinute'],
                additionalProperties: false,
              },
            },
            unavailabilityPeriods: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  startAt: { type: 'string' },
                  endAt: { type: 'string' },
                },
                required: ['startAt', 'endAt'],
                additionalProperties: false,
              },
            },
          },
          required: ['timeZone', 'weeklyWorkingHours', 'unavailabilityPeriods'],
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const input = request.body as AvailabilityInput
      const fieldErrors = validateAvailability(input)
      if (fieldErrors.length > 0) {
        reply.code(422).send({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Проверьте настройки доступности',
            fieldErrors,
          },
        })
        return
      }
      return replaceAvailability(database, input)
    },
  )
}
