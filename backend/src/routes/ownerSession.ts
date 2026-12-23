import { Algorithm, hash, verify } from '@node-rs/argon2'
import type { FastifyInstance } from 'fastify'
import {
  clearedSessionCookie,
  createCsrfToken,
  createSessionId,
  hashSessionId,
  idleSessionLifetime,
  insertOwnerSession,
  sessionCookie,
  type OwnerContext,
} from '../ownerAuth.js'
import { runWriterTransaction } from '../writer.js'

export async function ownerSessionRoutes(
  app: FastifyInstance,
  context: OwnerContext,
) {
  const { database, owner, now } = context

  if (owner) {
    const settings = database
      .prepare(
        `SELECT password_hash, deployment_password_hash
         FROM owner_settings WHERE id = 1`,
      )
      .get() as {
      password_hash: string | null
      deployment_password_hash: string | null
    }
    if (settings.deployment_password_hash !== owner.passwordHash) {
      runWriterTransaction(database, () => {
        database
          .prepare(
            `UPDATE owner_settings
             SET password_hash = ?, deployment_password_hash = ?, updated_at = ?
             WHERE id = 1`,
          )
          .run(owner.passwordHash, owner.passwordHash, now())
        database.prepare('DELETE FROM owner_sessions').run()
      })
    }
  }

  const cleanupExpiredSessions = () => {
    try {
      const timestamp = now()
      runWriterTransaction(database, () => {
        database
          .prepare(
            `DELETE FROM owner_sessions
             WHERE absolute_expires_at < ? OR last_seen_at + ? < ?`,
          )
          .run(timestamp, idleSessionLifetime, timestamp)
      })
    } catch (error) {
      app.log.error({ err: error }, 'Owner session cleanup failed')
    }
  }
  cleanupExpiredSessions()
  const cleanupTimer = setInterval(cleanupExpiredSessions, 60 * 60 * 1000)
  cleanupTimer.unref()
  app.addHook('onClose', async () => {
    clearInterval(cleanupTimer)
  })

  interface LoginAttempts {
    failures: number
    windowStartedAt: number
    blockedUntil: number
  }
  const loginAttempts = new Map<string, LoginAttempts>()
  const attemptKeys = (login: string, ip: string) => [
    `login:${login}`,
    `ip:${ip}`,
  ]
  const retryAfter = (keys: string[]) => {
    const blockedUntil = Math.max(
      0,
      ...keys.map((key) => loginAttempts.get(key)?.blockedUntil ?? 0),
    )
    return Math.ceil((blockedUntil - now()) / 1000)
  }
  const recordFailure = (keys: string[]) => {
    const timestamp = now()
    for (const key of keys) {
      const previous = loginAttempts.get(key)
      const attempts =
        !previous || timestamp - previous.windowStartedAt >= 15 * 60 * 1000
          ? { failures: 0, windowStartedAt: timestamp, blockedUntil: 0 }
          : previous
      attempts.failures += 1
      if (attempts.failures >= 5) {
        const delaySeconds = Math.min(2 ** (attempts.failures - 5), 15 * 60)
        attempts.blockedUntil = timestamp + delaySeconds * 1000
      }
      loginAttempts.set(key, attempts)
    }
  }

  app.get('/api/owner/session', async (request) => {
    return {
      login: owner!.login,
      csrfToken: createCsrfToken(
        request.ownerSession!.idHash,
        owner!.csrfSecret,
      ),
    }
  })

  app.delete('/api/owner/session', async (request, reply) => {
    runWriterTransaction(database, () => {
      database
        .prepare('DELETE FROM owner_sessions WHERE id_hash = ?')
        .run(request.ownerSession!.idHash)
    })
    reply.header('Set-Cookie', clearedSessionCookie(context.secureCookies))
    reply.code(204).send()
  })

  app.put(
    '/api/owner/password',
    {
      schema: {
        body: {
          type: 'object',
          properties: {
            currentPassword: { type: 'string', minLength: 1, maxLength: 128 },
            newPassword: { type: 'string' },
          },
          required: ['currentPassword', 'newPassword'],
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const passwords = request.body as {
        currentPassword: string
        newPassword: string
      }
      const newPasswordLength = Array.from(passwords.newPassword).length
      if (newPasswordLength < 12 || newPasswordLength > 128) {
        reply.code(422).send({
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
        return
      }

      const settings = database
        .prepare('SELECT password_hash FROM owner_settings WHERE id = 1')
        .get() as { password_hash: string }
      const passwordMatches =
        settings.password_hash.startsWith('$argon2id$') &&
        (await verify(settings.password_hash, passwords.currentPassword))
      if (!passwordMatches) {
        reply.code(403).send({
          error: {
            code: 'INVALID_CURRENT_PASSWORD',
            message: 'Неверный текущий пароль',
          },
        })
        return
      }

      const nextPasswordHash = await hash(passwords.newPassword, {
        algorithm: Algorithm.Argon2id,
      })
      const sessionId = createSessionId()
      const idHash = hashSessionId(sessionId)
      const createdAt = now()

      runWriterTransaction(database, () => {
        database
          .prepare(
            'UPDATE owner_settings SET password_hash = ?, updated_at = ? WHERE id = 1',
          )
          .run(nextPasswordHash, createdAt)
        database.prepare('DELETE FROM owner_sessions').run()
        insertOwnerSession(database, idHash, createdAt)
      })

      reply.header(
        'Set-Cookie',
        sessionCookie(sessionId, context.secureCookies),
      )
      return { csrfToken: createCsrfToken(idHash, owner!.csrfSecret) }
    },
  )

  app.post(
    '/api/owner/session',
    {
      schema: {
        body: {
          type: 'object',
          properties: {
            login: { type: 'string', minLength: 1, maxLength: 254 },
            password: { type: 'string', minLength: 1, maxLength: 128 },
          },
          required: ['login', 'password'],
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const credentials = request.body as { login: string; password: string }
      const keys = attemptKeys(credentials.login, request.ip)
      const retryAfterSeconds = retryAfter(keys)
      if (retryAfterSeconds > 0) {
        reply.header('Retry-After', retryAfterSeconds)
        reply.code(429).send({
          error: {
            code: 'RATE_LIMITED',
            message: 'Слишком много попыток входа. Повторите позже',
          },
        })
        return
      }

      const settings = database
        .prepare('SELECT password_hash FROM owner_settings WHERE id = 1')
        .get() as { password_hash: string }
      const passwordMatches =
        settings.password_hash.startsWith('$argon2id$') &&
        (await verify(settings.password_hash, credentials.password))
      if (credentials.login !== owner!.login || !passwordMatches) {
        recordFailure(keys)
        reply.code(401).send({
          error: {
            code: 'INVALID_CREDENTIALS',
            message: 'Неверный логин или пароль',
          },
        })
        return
      }

      const sessionId = createSessionId()
      for (const key of keys) loginAttempts.delete(key)
      const idHash = hashSessionId(sessionId)
      const createdAt = now()
      runWriterTransaction(database, () => {
        insertOwnerSession(database, idHash, createdAt)
      })

      reply.header(
        'Set-Cookie',
        sessionCookie(sessionId, context.secureCookies),
      )
      return {
        login: owner!.login,
        csrfToken: createCsrfToken(idHash, owner!.csrfSecret),
      }
    },
  )
}
