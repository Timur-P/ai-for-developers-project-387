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
const newPassword = 'новый пароль владельца'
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

async function createApp(configuredPasswordHash = passwordHash) {
  app = await buildApp({
    databasePath,
    logger: false,
    now: () => now,
    owner: {
      login,
      passwordHash: configuredPasswordHash,
      csrfSecret: 'test-csrf-secret-with-at-least-256-bits',
      allowedOrigins: [origin],
    },
  })
  return app
}

async function loginRequest(secret = password) {
  if (!app) throw new Error('App is not initialized')
  return app.inject({
    method: 'POST',
    url: '/api/owner/session',
    headers: { origin },
    payload: { login, password: secret },
  })
}

function cookieFrom(response: { headers: { 'set-cookie'?: unknown } }) {
  return (response.headers['set-cookie'] as string).split(';', 1)[0]
}

describe('PUT /api/owner/password', () => {
  it('применяет новый deployment-хеш для восстановления и отзывает прежние сессии', async () => {
    await createApp()
    const previousLogin = await loginRequest()
    const previousCookie = cookieFrom(previousLogin)
    await app!.close()
    app = undefined

    const recoveredPassword = 'восстановленный пароль владельца'
    const recoveredHash = hashSync(recoveredPassword, {
      algorithm: Algorithm.Argon2id,
    })
    await createApp(recoveredHash)

    expect((await loginRequest()).statusCode).toBe(401)
    const recoveredLogin = await loginRequest(recoveredPassword)
    expect(recoveredLogin.statusCode).toBe(200)
    const revoked = await app!.inject({
      method: 'GET',
      url: '/api/owner/session',
      headers: { cookie: previousCookie },
    })
    expect(revoked.statusCode).toBe(401)

    await app!.close()
    app = undefined
    await createApp(recoveredHash)
    const persisted = await app!.inject({
      method: 'GET',
      url: '/api/owner/session',
      headers: { cookie: cookieFrom(recoveredLogin) },
    })
    expect(persisted.statusCode).toBe(200)
  })

  it('меняет Argon2id-пароль, отзывает все старые cookie и выдаёт новую сессию с CSRF', async () => {
    await createApp()
    const firstLogin = await loginRequest()
    const secondLogin = await loginRequest()
    const firstCookie = cookieFrom(firstLogin)
    const secondCookie = cookieFrom(secondLogin)
    const oldCsrfToken = firstLogin.json().csrfToken as string

    const response = await app!.inject({
      method: 'PUT',
      url: '/api/owner/password',
      headers: {
        cookie: firstCookie,
        origin,
        'x-csrf-token': oldCsrfToken,
      },
      payload: { currentPassword: password, newPassword },
    })

    expect(response.statusCode).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.json()).toEqual({
      csrfToken: expect.stringMatching(/^[a-f0-9]{64}$/),
    })
    expect(response.json().csrfToken).not.toBe(oldCsrfToken)
    const newCookie = cookieFrom(response)
    expect(newCookie).not.toBe(firstCookie)
    expect(newCookie).not.toBe(secondCookie)
    expect(response.headers['set-cookie']).toMatch(
      /^owner_session=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Lax; Path=\/$/,
    )

    for (const oldCookie of [firstCookie, secondCookie]) {
      const revoked = await app!.inject({
        method: 'GET',
        url: '/api/owner/session',
        headers: { cookie: oldCookie },
      })
      expect(revoked.statusCode).toBe(401)
    }
    const current = await app!.inject({
      method: 'GET',
      url: '/api/owner/session',
      headers: { cookie: newCookie },
    })
    expect(current.statusCode).toBe(200)
    expect(current.json()).toEqual({
      login,
      csrfToken: response.json().csrfToken,
    })

    expect((await loginRequest()).statusCode).toBe(401)
    expect((await loginRequest(newPassword)).statusCode).toBe(200)
    await app!.close()
    app = undefined
    const database = openDatabase(databasePath)
    const settings = database
      .prepare('SELECT password_hash FROM owner_settings WHERE id = 1')
      .get() as { password_hash: string }
    database.close()
    expect(settings.password_hash).toMatch(/^\$argon2id\$/)
    expect(settings.password_hash).not.toBe(passwordHash)
    expect(settings.password_hash).not.toContain(newPassword)

    await createApp()
    const persistedSession = await app!.inject({
      method: 'GET',
      url: '/api/owner/session',
      headers: { cookie: newCookie },
    })
    expect(persistedSession.statusCode).toBe(200)
    expect((await loginRequest()).statusCode).toBe(401)
    expect((await loginRequest(newPassword)).statusCode).toBe(200)
  })

  it('не меняет пароль и не завершает сессию при неверном текущем пароле', async () => {
    await createApp()
    const loginResponse = await loginRequest()
    const cookie = cookieFrom(loginResponse)
    const csrfToken = loginResponse.json().csrfToken as string

    const response = await app!.inject({
      method: 'PUT',
      url: '/api/owner/password',
      headers: { cookie, origin, 'x-csrf-token': csrfToken },
      payload: { currentPassword: 'wrong password', newPassword },
    })

    expect(response.statusCode).toBe(403)
    expect(response.json()).toEqual({
      error: {
        code: 'INVALID_CURRENT_PASSWORD',
        message: 'Неверный текущий пароль',
      },
    })
    expect(response.headers['set-cookie']).toBeUndefined()
    const current = await app!.inject({
      method: 'GET',
      url: '/api/owner/session',
      headers: { cookie },
    })
    expect(current.statusCode).toBe(200)
    expect(current.json().csrfToken).toBe(csrfToken)
    expect((await loginRequest()).statusCode).toBe(200)
    expect((await loginRequest(newPassword)).statusCode).toBe(401)
  })

  it.each(['a'.repeat(11), 'a'.repeat(129)])(
    'отклоняет новый пароль вне границ 12–128 символов без смены состояния',
    async (invalidPassword) => {
      await createApp()
      const loginResponse = await loginRequest()
      const cookie = cookieFrom(loginResponse)
      const csrfToken = loginResponse.json().csrfToken as string

      const response = await app!.inject({
        method: 'PUT',
        url: '/api/owner/password',
        headers: { cookie, origin, 'x-csrf-token': csrfToken },
        payload: { currentPassword: password, newPassword: invalidPassword },
      })

      expect(response.statusCode).toBe(422)
      expect(response.json()).toEqual({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Некорректный новый пароль',
          fieldErrors: [
            {
              field: 'newPassword',
              message: 'Пароль должен содержать от 12 до 128 символов',
            },
          ],
        },
      })
      expect(response.headers['set-cookie']).toBeUndefined()
      expect((await loginRequest()).statusCode).toBe(200)
    },
  )

  it('откатывает пароль и все сессии при сбое создания новой сессии', async () => {
    await createApp()
    const firstLogin = await loginRequest()
    const secondLogin = await loginRequest()
    const firstCookie = cookieFrom(firstLogin)
    const secondCookie = cookieFrom(secondLogin)
    const csrfToken = firstLogin.json().csrfToken as string
    const database = openDatabase(databasePath)
    database.exec(`
      CREATE TRIGGER fail_password_session_rotation
      BEFORE INSERT ON owner_sessions
      BEGIN
        SELECT RAISE(ABORT, 'forced session rotation failure');
      END
    `)
    database.close()

    const response = await app!.inject({
      method: 'PUT',
      url: '/api/owner/password',
      headers: { cookie: firstCookie, origin, 'x-csrf-token': csrfToken },
      payload: { currentPassword: password, newPassword },
    })

    const persisted = openDatabase(databasePath)
    const settings = persisted
      .prepare('SELECT password_hash FROM owner_settings WHERE id = 1')
      .get() as { password_hash: string }
    const sessions = persisted
      .prepare('SELECT COUNT(*) AS count FROM owner_sessions')
      .get() as { count: number }
    persisted.exec('DROP TRIGGER fail_password_session_rotation')
    persisted.close()
    expect(settings.password_hash).toBe(passwordHash)
    expect(sessions.count).toBe(2)

    expect(response.statusCode).toBe(500)
    expect(response.json().error.code).toBe('INTERNAL_ERROR')
    expect(response.headers['set-cookie']).toBeUndefined()
    for (const oldCookie of [firstCookie, secondCookie]) {
      const current = await app!.inject({
        method: 'GET',
        url: '/api/owner/session',
        headers: { cookie: oldCookie },
      })
      expect(current.statusCode).toBe(200)
    }
    expect((await loginRequest(newPassword)).statusCode).toBe(401)
    expect((await loginRequest()).statusCode).toBe(200)
  })
})
