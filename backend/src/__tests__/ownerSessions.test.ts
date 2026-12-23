import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Algorithm, hashSync } from '@node-rs/argon2'
import type { FastifyInstance } from 'fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'
import { openDatabase } from '../database.js'

const login = 'owner'
const password = 'correct horse battery staple'
const passwordHash = hashSync(password, { algorithm: Algorithm.Argon2id })
const origin = 'http://localhost:5173'
const initialNow = Date.parse('2026-01-01T00:00:00.000Z')

let app: FastifyInstance | undefined
let testDirectory: string
let databasePath: string
let now: number

beforeEach(async () => {
  testDirectory = await mkdtemp(path.join(tmpdir(), 'call-calendar-'))
  databasePath = path.join(testDirectory, 'calendar.sqlite')
  now = initialNow
})

afterEach(async () => {
  await app?.close()
  app = undefined
  await rm(testDirectory, { recursive: true, force: true })
})

async function createApp(registerRoutes?: (app: FastifyInstance) => void) {
  app = await buildApp({
    databasePath,
    logger: false,
    now: () => now,
    registerRoutes,
    owner: {
      login,
      passwordHash,
      csrfSecret: 'test-csrf-secret-with-at-least-256-bits',
      allowedOrigins: [origin],
    },
  })
  return app
}

async function loginRequest() {
  if (!app) throw new Error('App is not initialized')
  return app.inject({
    method: 'POST',
    url: '/api/owner/session',
    headers: { origin },
    payload: { login, password },
  })
}

describe('POST /api/owner/session', () => {
  it('проверяет Argon2id-пароль и создаёт непрозрачную серверную сессию', async () => {
    const app = await createApp()

    const response = await loginRequest()

    expect(response.statusCode).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.json()).toEqual({
      login,
      csrfToken: expect.stringMatching(/^[a-f0-9]{64}$/),
    })
    const setCookie = response.headers['set-cookie'] as string
    expect(setCookie).toMatch(
      /^owner_session=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Lax; Path=\/$/,
    )
    expect(setCookie).not.toContain('Domain=')
    expect(setCookie).not.toContain('Secure')

    await app.close()
    const rawSessionId = setCookie!.match(/^owner_session=([^;]+)/)![1]
    expect(Buffer.from(rawSessionId, 'base64url')).toHaveLength(32)
    const database = openDatabase(databasePath)
    const sessions = database
      .prepare('SELECT id_hash FROM owner_sessions')
      .all() as unknown as { id_hash: string }[]
    database.close()
    expect(sessions).toHaveLength(1)
    expect(sessions[0].id_hash).toBe(
      createHash('sha256').update(rawSessionId).digest('hex'),
    )
    expect(JSON.stringify(sessions)).not.toContain(rawSessionId)
  })

  it('возвращает одинаковую ошибку для неверного логина и пароля', async () => {
    await createApp()

    for (const credentials of [
      { login: 'other', password },
      { login, password: 'wrong password' },
    ]) {
      const response = await app!.inject({
        method: 'POST',
        url: '/api/owner/session',
        headers: { origin },
        payload: credentials,
      })

      expect(response.statusCode).toBe(401)
      expect(response.json()).toEqual({
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'Неверный логин или пароль',
        },
      })
      expect(response.headers['set-cookie']).toBeUndefined()
    }
  })
})

describe('Production security', () => {
  it('перенаправляет на HTTPS, добавляет HSTS и Secure cookie', async () => {
    const productionOrigin = 'https://calendar.example'
    app = await buildApp({
      databasePath,
      logger: false,
      now: () => now,
      nodeEnv: 'production',
      trustProxy: true,
      appOrigin: productionOrigin,
      owner: {
        login,
        passwordHash,
        csrfSecret: 'test-csrf-secret-with-at-least-256-bits',
        allowedOrigins: [productionOrigin],
      },
    })

    const plainHttp = await app.inject({
      method: 'GET',
      url: '/health?check=1',
      headers: { 'x-forwarded-proto': 'http' },
    })
    expect(plainHttp.statusCode).toBe(308)
    expect(plainHttp.headers.location).toBe(
      'https://calendar.example/health?check=1',
    )
    expect(plainHttp.headers['strict-transport-security']).toBe(
      'max-age=31536000; includeSubDomains',
    )

    const loginResponse = await app.inject({
      method: 'POST',
      url: '/api/owner/session',
      headers: {
        origin: productionOrigin,
        'x-forwarded-proto': 'https',
      },
      payload: { login, password },
    })
    expect(loginResponse.statusCode).toBe(200)
    expect(loginResponse.headers['set-cookie']).toContain('; Secure')
    expect(loginResponse.headers['strict-transport-security']).toBe(
      'max-age=31536000; includeSubDomains',
    )
  })
})

describe('Rate limit входа', () => {
  it('ограничивает попытки по логину и IP с возрастающей задержкой', async () => {
    await createApp()
    const request = {
      method: 'POST',
      url: '/api/owner/session',
      headers: { origin },
      remoteAddress: '192.0.2.10',
    } as const

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await app!.inject({
        ...request,
        payload: { login, password: 'wrong password' },
      })
      expect(response.statusCode).toBe(401)
    }

    const limited = await app!.inject({
      ...request,
      payload: { login, password },
    })
    expect(limited.statusCode).toBe(429)
    expect(limited.headers['retry-after']).toBe('1')
    expect(limited.json()).toEqual({
      error: {
        code: 'RATE_LIMITED',
        message: 'Слишком много попыток входа. Повторите позже',
      },
    })

    const sameIp = await app!.inject({
      ...request,
      payload: { login: 'another', password },
    })
    expect(sameIp.statusCode).toBe(429)
    const sameLogin = await app!.inject({
      ...request,
      remoteAddress: '192.0.2.11',
      payload: { login, password },
    })
    expect(sameLogin.statusCode).toBe(429)

    now += 1000
    const sixthFailure = await app!.inject({
      ...request,
      payload: { login, password: 'wrong password' },
    })
    expect(sixthFailure.statusCode).toBe(401)
    const increasedDelay = await app!.inject({
      ...request,
      payload: { login, password: 'wrong password' },
    })
    expect(increasedDelay.statusCode).toBe(429)
    expect(increasedDelay.headers['retry-after']).toBe('2')
  })
})

describe('Guard owner-маршрутов', () => {
  it('защищает каждый owner-маршрут и обновляет last_seen не чаще раза в минуту', async () => {
    await createApp((app) => {
      app.get('/api/owner/protected', async () => ({ protected: true }))
    })

    const unauthenticated = await app!.inject({
      method: 'GET',
      url: '/api/owner/protected',
    })
    expect(unauthenticated.statusCode).toBe(401)
    expect(unauthenticated.body).not.toContain('protected":true')

    const loginResponse = await loginRequest()
    const cookie = (loginResponse.headers['set-cookie'] as string).split(
      ';',
      1,
    )[0]
    now = initialNow + 59_999
    await app!.inject({
      method: 'GET',
      url: '/api/owner/protected',
      headers: { cookie },
    })
    let database = openDatabase(databasePath)
    let session = database
      .prepare('SELECT last_seen_at FROM owner_sessions')
      .get() as { last_seen_at: number }
    database.close()
    expect(session.last_seen_at).toBe(initialNow)

    now = initialNow + 60_000
    const protectedResponse = await app!.inject({
      method: 'GET',
      url: '/api/owner/protected',
      headers: { cookie },
    })
    expect(protectedResponse.statusCode).toBe(200)
    expect(protectedResponse.json()).toEqual({ protected: true })
    database = openDatabase(databasePath)
    session = database
      .prepare('SELECT last_seen_at FROM owner_sessions')
      .get() as { last_seen_at: number }
    database.close()
    expect(session.last_seen_at).toBe(initialNow + 60_000)
  })
})

describe('DELETE /api/owner/session', () => {
  it('требует Origin и CSRF, отзывает только текущую сессию и сохраняет другие после перезапуска', async () => {
    await createApp()
    const firstLogin = await loginRequest()
    const secondLogin = await loginRequest()
    const firstCookie = (firstLogin.headers['set-cookie'] as string).split(
      ';',
      1,
    )[0]
    const secondCookie = (secondLogin.headers['set-cookie'] as string).split(
      ';',
      1,
    )[0]
    const csrfToken = firstLogin.json().csrfToken as string

    const missingCsrf = await app!.inject({
      method: 'DELETE',
      url: '/api/owner/session',
      headers: { cookie: firstCookie, origin },
    })
    expect(missingCsrf.statusCode).toBe(403)
    expect(missingCsrf.json()).toEqual({
      error: {
        code: 'CSRF_INVALID',
        message: 'Некорректный CSRF-токен. Обновите страницу',
      },
    })

    const wrongOrigin = await app!.inject({
      method: 'DELETE',
      url: '/api/owner/session',
      headers: {
        cookie: firstCookie,
        origin: 'https://attacker.example',
        'x-csrf-token': csrfToken,
      },
    })
    expect(wrongOrigin.statusCode).toBe(403)
    expect(wrongOrigin.json().error.code).toBe('CSRF_INVALID')

    const wrongCsrf = await app!.inject({
      method: 'DELETE',
      url: '/api/owner/session',
      headers: {
        cookie: firstCookie,
        origin,
        'x-csrf-token': '0'.repeat(64),
      },
    })
    expect(wrongCsrf.statusCode).toBe(403)

    const stillAuthenticated = await app!.inject({
      method: 'GET',
      url: '/api/owner/session',
      headers: { cookie: firstCookie },
    })
    expect(stillAuthenticated.statusCode).toBe(200)

    const logout = await app!.inject({
      method: 'DELETE',
      url: '/api/owner/session',
      headers: { cookie: firstCookie, origin, 'x-csrf-token': csrfToken },
    })
    expect(logout.statusCode).toBe(204)
    expect(logout.body).toBe('')
    expect(logout.headers['set-cookie']).toBe(
      'owner_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    )

    const revoked = await app!.inject({
      method: 'GET',
      url: '/api/owner/session',
      headers: { cookie: firstCookie },
    })
    expect(revoked.statusCode).toBe(401)
    const otherSession = await app!.inject({
      method: 'GET',
      url: '/api/owner/session',
      headers: { cookie: secondCookie },
    })
    expect(otherSession.statusCode).toBe(200)

    await app!.close()
    app = undefined
    await createApp()
    const persisted = await app!.inject({
      method: 'GET',
      url: '/api/owner/session',
      headers: { cookie: secondCookie },
    })
    expect(persisted.statusCode).toBe(200)
  })
})

describe('Сроки и хранение сессий', () => {
  it.each([
    ['idle', 12 * 60 * 60 * 1000],
    ['абсолютный', 7 * 24 * 60 * 60 * 1000],
  ])(
    'действует ровно на границе %s срока и истекает через 1 мс',
    async (_name, lifetime) => {
      await createApp()
      const loginResponse = await loginRequest()
      const cookie = (loginResponse.headers['set-cookie'] as string).split(
        ';',
        1,
      )[0]

      now = initialNow + lifetime
      if (lifetime === 7 * 24 * 60 * 60 * 1000) {
        const database = openDatabase(databasePath)
        database.prepare('UPDATE owner_sessions SET last_seen_at = ?').run(now)
        database.close()
      }
      const atBoundary = await app!.inject({
        method: 'GET',
        url: '/api/owner/session',
        headers: { cookie },
      })
      expect(atBoundary.statusCode).toBe(200)

      now += 1
      const expired = await app!.inject({
        method: 'GET',
        url: '/api/owner/session',
        headers: { cookie },
      })
      expect(expired.statusCode).toBe(401)
      expect(expired.json().error.code).toBe('UNAUTHENTICATED')
      const database = openDatabase(databasePath)
      const count = database
        .prepare('SELECT COUNT(*) AS count FROM owner_sessions')
        .get() as { count: number }
      database.close()
      expect(count.count).toBe(0)
    },
  )

  it('очищает все истёкшие сессии при запуске', async () => {
    await createApp()
    await loginRequest()
    await app!.close()
    app = undefined
    now = initialNow + 12 * 60 * 60 * 1000 + 1

    await createApp()

    const database = openDatabase(databasePath)
    const count = database
      .prepare('SELECT COUNT(*) AS count FROM owner_sessions')
      .get() as { count: number }
    database.close()
    expect(count.count).toBe(0)
  })
})

describe('GET /api/owner/session', () => {
  it('отклоняет запрос без сессии', async () => {
    await createApp()

    const response = await app!.inject({
      method: 'GET',
      url: '/api/owner/session',
    })

    expect(response.statusCode).toBe(401)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.json()).toEqual({
      error: {
        code: 'UNAUTHENTICATED',
        message: 'Требуется вход владельца',
      },
    })
  })

  it('возвращает текущую сессию без изменения last_seen', async () => {
    await createApp()
    const loginResponse = await loginRequest()
    const cookie = (loginResponse.headers['set-cookie'] as string).split(
      ';',
      1,
    )[0]

    now += 5 * 60 * 1000
    const response = await app!.inject({
      method: 'GET',
      url: '/api/owner/session',
      headers: { cookie },
    })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual(loginResponse.json())
    expect(response.headers['set-cookie']).toBeUndefined()
    const database = openDatabase(databasePath)
    const session = database
      .prepare('SELECT last_seen_at FROM owner_sessions')
      .get() as { last_seen_at: number }
    database.close()
    expect(session.last_seen_at).toBe(initialNow)
  })
})
