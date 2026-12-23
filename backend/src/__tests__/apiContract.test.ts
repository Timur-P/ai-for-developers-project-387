import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { FastifyInstance } from 'fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'
import { openDatabase } from '../database.js'

let app: FastifyInstance | undefined
let testDirectory: string

beforeEach(async () => {
  testDirectory = await mkdtemp(path.join(tmpdir(), 'call-calendar-'))
})

afterEach(async () => {
  await app?.close()
  app = undefined
  await rm(testDirectory, { recursive: true, force: true })
})

async function createApp(registerRoutes?: (app: FastifyInstance) => void) {
  app = await buildApp({
    databasePath: path.join(testDirectory, 'calendar.sqlite'),
    logger: false,
    registerRoutes,
  })
  return app
}

describe('Общий API-контракт ошибок', () => {
  it('скрывает детали неожиданной ошибки хранилища', async () => {
    const databasePath = path.join(testDirectory, 'calendar.sqlite')
    const database = openDatabase(databasePath)
    database.exec('DROP TABLE meeting_types')
    database.close()
    const app = await createApp()

    const response = await app.inject({
      method: 'GET',
      url: '/api/meeting-types',
    })

    expect(response.statusCode).toBe(500)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.json()).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Внутренняя ошибка сервера',
      },
    })
    expect(response.body).not.toContain('SQL')
    expect(response.body).not.toContain('meeting_types')
    expect(response.body).not.toContain('at ')
  })

  it('принимает 64 KiB и отклоняет payload на один байт больше', async () => {
    const app = await createApp((app) => {
      app.post('/api/contract-test', async () => ({ ok: true }))
    })
    const request = {
      method: 'POST',
      url: '/api/contract-test',
      headers: { 'content-type': 'application/json' },
    } as const

    const atLimit = await app.inject({
      ...request,
      payload: '{}'.padEnd(64 * 1024),
    })
    const overLimit = await app.inject({
      ...request,
      payload: '{}'.padEnd(64 * 1024 + 1),
    })

    expect(atLimit.statusCode).toBe(200)
    expect(overLimit.statusCode).toBe(413)
    expect(overLimit.headers['cache-control']).toBe('no-store')
    expect(overLimit.json()).toEqual({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Размер JSON не должен превышать 64 KiB',
      },
    })
  })

  it('отклоняет неподдерживаемый Content-Type', async () => {
    const app = await createApp((app) => {
      app.post('/api/contract-test', async () => ({ ok: true }))
    })

    const response = await app.inject({
      method: 'POST',
      url: '/api/contract-test',
      headers: { 'content-type': 'text/plain' },
      payload: 'name=call',
    })

    expect(response.statusCode).toBe(415)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.json()).toEqual({
      error: {
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'Ожидается JSON в кодировке UTF-8',
      },
    })
  })

  it('считает пустое JSON-тело некорректным JSON', async () => {
    const app = await createApp((app) => {
      app.post('/api/contract-test', async () => ({ ok: true }))
    })

    const response = await app.inject({
      method: 'POST',
      url: '/api/contract-test',
      headers: { 'content-type': 'application/json' },
      payload: '',
    })

    expect(response.statusCode).toBe(400)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.json()).toEqual({
      error: {
        code: 'MALFORMED_JSON',
        message: 'Некорректный JSON',
      },
    })
  })

  it('отклоняет неизвестные поля JSON-тела', async () => {
    const app = await createApp((app) => {
      app.post(
        '/api/contract-test',
        {
          schema: {
            body: {
              type: 'object',
              properties: { name: { type: 'string' } },
              required: ['name'],
              additionalProperties: false,
            },
          },
        },
        async () => ({ ok: true }),
      )
    })

    const response = await app.inject({
      method: 'POST',
      url: '/api/contract-test',
      headers: { 'content-type': 'application/json' },
      payload: { name: 'Звонок', unexpected: true },
    })

    expect(response.statusCode).toBe(400)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.json()).toEqual({
      error: {
        code: 'INVALID_REQUEST',
        message: 'Некорректный запрос',
      },
    })
  })

  it('отклоняет malformed JSON без раскрытия ошибки парсера', async () => {
    const app = await createApp((app) => {
      app.post('/api/contract-test', async () => ({ ok: true }))
    })

    const response = await app.inject({
      method: 'POST',
      url: '/api/contract-test',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      payload: '{"unexpected":',
    })

    expect(response.statusCode).toBe(400)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.json()).toEqual({
      error: {
        code: 'MALFORMED_JSON',
        message: 'Некорректный JSON',
      },
    })
    expect(response.body).not.toContain('Unexpected')
  })

  it('отклоняет неизвестные query-параметры', async () => {
    const app = await createApp()

    const response = await app.inject({
      method: 'GET',
      url: '/api/meeting-types?unexpected=value',
    })

    expect(response.statusCode).toBe(400)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.json()).toEqual({
      error: {
        code: 'INVALID_REQUEST',
        message: 'Некорректный запрос',
      },
    })
  })

  it('отклоняет неизвестные query-параметры на всех API-операциях', async () => {
    const app = await createApp()
    const requests = [
      { method: 'GET', url: '/api/owner/availability?unexpected=value' },
      { method: 'PUT', url: '/api/owner/availability?unexpected=value' },
      { method: 'GET', url: '/api/owner/session?unexpected=value' },
      { method: 'DELETE', url: '/api/owner/session?unexpected=value' },
      { method: 'POST', url: '/api/owner/session?unexpected=value' },
      { method: 'PUT', url: '/api/owner/password?unexpected=value' },
      { method: 'POST', url: '/api/bookings?unexpected=value' },
      { method: 'GET', url: '/api/confirmations/token?unexpected=value' },
      { method: 'POST', url: '/api/owner/meeting-types?unexpected=value' },
    ] as const

    for (const request of requests) {
      const response = await app.inject(request)
      expect(response.statusCode, request.url).toBe(400)
      expect(response.json().error.code, request.url).toBe('INVALID_REQUEST')
    }
  })

  it('возвращает envelope и no-store для неизвестного API-маршрута', async () => {
    const app = await createApp()

    const response = await app.inject({
      method: 'GET',
      url: '/api/does-not-exist',
    })

    expect(response.statusCode).toBe(404)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.json()).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Ресурс не найден',
      },
    })
  })
})
