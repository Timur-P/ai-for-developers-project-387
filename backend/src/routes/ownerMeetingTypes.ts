import { randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import { runWriterTransaction } from '../writer.js'

interface MeetingTypeRow {
  id: string
  name: string
  description: string
  duration_minutes: number
  status: 'active' | 'archived'
  created_at: number
}

interface OwnerMeetingTypeContext {
  database: DatabaseSync
  now: () => number
}

function toOwnerMeetingType(row: MeetingTypeRow) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    durationMinutes: row.duration_minutes,
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
  }
}

interface MeetingTypeValues {
  name: string
  description: string
  durationMinutes: number
}

function validateMeetingTypeValues({
  name,
  description,
  durationMinutes,
}: MeetingTypeValues) {
  const fieldErrors: { field: string; message: string }[] = []
  if ([...name].length < 1 || [...name].length > 100) {
    fieldErrors.push({
      field: 'name',
      message: 'Введите название длиной от 1 до 100 символов',
    })
  }
  if ([...description].length < 1 || [...description].length > 2000) {
    fieldErrors.push({
      field: 'description',
      message: 'Введите описание длиной от 1 до 2000 символов',
    })
  }
  if (
    !Number.isInteger(durationMinutes) ||
    durationMinutes < 5 ||
    durationMinutes > 480
  ) {
    fieldErrors.push({
      field: 'durationMinutes',
      message: 'Введите целую длительность от 5 до 480 минут',
    })
  }
  return fieldErrors
}

export async function ownerMeetingTypeRoutes(
  app: FastifyInstance,
  { database, now }: OwnerMeetingTypeContext,
) {
  app.get(
    '/api/owner/meeting-types',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['active', 'archived'] },
          },
          additionalProperties: false,
        },
      },
    },
    async (request) => {
      const { status } = request.query as {
        status?: 'active' | 'archived'
      }
      const rows = database
        .prepare(
          `SELECT id, name, description, duration_minutes, status, created_at
           FROM meeting_types
           ${status ? 'WHERE status = ?' : ''}
           ORDER BY created_at, id`,
        )
        .all(...(status ? [status] : [])) as unknown as MeetingTypeRow[]
      return { items: rows.map(toOwnerMeetingType) }
    },
  )

  app.get(
    '/api/owner/meeting-types/:id',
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
      const { id } = request.params as { id: string }
      const row = database
        .prepare(
          `SELECT id, name, description, duration_minutes, status, created_at
           FROM meeting_types WHERE id = ?`,
        )
        .get(id) as MeetingTypeRow | undefined
      if (!row) {
        reply.code(404).send({
          error: {
            code: 'MEETING_TYPE_NOT_FOUND',
            message: 'Тип встречи не найден',
          },
        })
        return
      }
      return toOwnerMeetingType(row)
    },
  )

  app.patch(
    '/api/owner/meeting-types/:id',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: {},
          additionalProperties: false,
        },
        body: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            description: { type: 'string' },
            durationMinutes: { type: 'number' },
          },
          minProperties: 1,
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params as { id: string }
      const input = request.body as {
        name?: string
        description?: string
        durationMinutes?: number
      }
      const row = database
        .prepare(
          `SELECT id, name, description, duration_minutes, status, created_at
           FROM meeting_types WHERE id = ?`,
        )
        .get(id) as MeetingTypeRow | undefined
      if (!row) {
        reply.code(404).send({
          error: {
            code: 'MEETING_TYPE_NOT_FOUND',
            message: 'Тип встречи не найден',
          },
        })
        return
      }
      if (row.status === 'archived') {
        reply.code(409).send({
          error: {
            code: 'MEETING_TYPE_UNAVAILABLE',
            message: 'Архивный тип встречи нельзя редактировать',
          },
        })
        return
      }
      const updated = {
        ...row,
        name: input.name?.trim() ?? row.name,
        description: input.description?.trim() ?? row.description,
        duration_minutes: input.durationMinutes ?? row.duration_minutes,
      }
      const fieldErrors = validateMeetingTypeValues({
        name: updated.name,
        description: updated.description,
        durationMinutes: updated.duration_minutes,
      })
      if (fieldErrors.length > 0) {
        reply.code(422).send({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Проверьте поля формы',
            fieldErrors,
          },
        })
        return
      }
      runWriterTransaction(database, () => {
        database
          .prepare(
            `UPDATE meeting_types
             SET name = ?, description = ?, duration_minutes = ?
             WHERE id = ?`,
          )
          .run(updated.name, updated.description, updated.duration_minutes, id)
      })
      return toOwnerMeetingType(updated)
    },
  )

  app.post(
    '/api/owner/meeting-types/:id/archive',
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
      const { id } = request.params as { id: string }
      const row = database
        .prepare(
          `SELECT id, name, description, duration_minutes, status, created_at
           FROM meeting_types WHERE id = ?`,
        )
        .get(id) as MeetingTypeRow | undefined
      if (!row) {
        reply.code(404).send({
          error: {
            code: 'MEETING_TYPE_NOT_FOUND',
            message: 'Тип встречи не найден',
          },
        })
        return
      }
      if (row.status === 'active') {
        runWriterTransaction(database, () => {
          database
            .prepare(
              "UPDATE meeting_types SET status = 'archived' WHERE id = ?",
            )
            .run(id)
        })
        row.status = 'archived'
      }
      return toOwnerMeetingType(row)
    },
  )

  app.post(
    '/api/owner/meeting-types/:id/restore',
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
      const { id } = request.params as { id: string }
      const row = database
        .prepare(
          `SELECT id, name, description, duration_minutes, status, created_at
           FROM meeting_types WHERE id = ?`,
        )
        .get(id) as MeetingTypeRow | undefined
      if (!row) {
        reply.code(404).send({
          error: {
            code: 'MEETING_TYPE_NOT_FOUND',
            message: 'Тип встречи не найден',
          },
        })
        return
      }
      if (row.status === 'archived') {
        runWriterTransaction(database, () => {
          database
            .prepare("UPDATE meeting_types SET status = 'active' WHERE id = ?")
            .run(id)
        })
        row.status = 'active'
      }
      return toOwnerMeetingType(row)
    },
  )

  app.delete(
    '/api/owner/meeting-types/:id',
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
      const { id } = request.params as { id: string }
      try {
        const result = runWriterTransaction(database, () => {
          const meetingType = database
            .prepare('SELECT id FROM meeting_types WHERE id = ?')
            .get(id)
          if (!meetingType) {
            return {
              status: 404 as const,
              body: {
                error: {
                  code: 'MEETING_TYPE_NOT_FOUND',
                  message: 'Тип встречи не найден',
                },
              },
            }
          }
          const unused = database
            .prepare(
              `SELECT NOT EXISTS (
                 SELECT 1 FROM bookings WHERE meeting_type_id = ?
               ) AS unused`,
            )
            .get(id) as { unused: number }
          if (!unused.unused) {
            return {
              status: 409 as const,
              body: {
                error: {
                  code: 'MEETING_TYPE_HAS_BOOKINGS',
                  message: 'Нельзя удалить тип встречи с бронированиями',
                },
              },
            }
          }
          database.prepare('DELETE FROM meeting_types WHERE id = ?').run(id)
          return { status: 204 as const }
        })
        if (result.status === 204) {
          reply.code(204).send()
        } else {
          reply.code(result.status).send(result.body)
        }
      } catch (error) {
        if (
          error instanceof Error &&
          error.message.includes('FOREIGN KEY constraint failed')
        ) {
          reply.code(409).send({
            error: {
              code: 'MEETING_TYPE_HAS_BOOKINGS',
              message: 'Нельзя удалить тип встречи с бронированиями',
            },
          })
          return
        }
        throw error
      }
    },
  )

  app.post(
    '/api/owner/meeting-types',
    {
      schema: {
        body: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            description: { type: 'string' },
            durationMinutes: { type: 'number' },
          },
          required: ['name', 'description', 'durationMinutes'],
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const input = request.body as {
        name: string
        description: string
        durationMinutes: number
      }
      const name = input.name.trim()
      const description = input.description.trim()
      const fieldErrors = validateMeetingTypeValues({
        name,
        description,
        durationMinutes: input.durationMinutes,
      })
      if (fieldErrors.length > 0) {
        reply.code(422).send({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Проверьте поля формы',
            fieldErrors,
          },
        })
        return
      }

      const row: MeetingTypeRow = {
        id: randomUUID(),
        name,
        description,
        duration_minutes: input.durationMinutes,
        status: 'active',
        created_at: now(),
      }
      runWriterTransaction(database, () => {
        database
          .prepare(
            `INSERT INTO meeting_types (
              id, name, description, duration_minutes, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .run(
            row.id,
            row.name,
            row.description,
            row.duration_minutes,
            row.status,
            row.created_at,
          )
      })
      reply.code(201)
      return toOwnerMeetingType(row)
    },
  )
}
