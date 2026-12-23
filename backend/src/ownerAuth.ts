import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import { runWriterTransaction } from './writer.js'

export const ownerSessionCookie = 'owner_session'
export const absoluteSessionLifetime = 7 * 24 * 60 * 60 * 1000
export const idleSessionLifetime = 12 * 60 * 60 * 1000
export const lastSeenUpdateInterval = 60 * 1000

export interface OwnerOptions {
  login: string
  passwordHash: string
  csrfSecret: string
  allowedOrigins: string[]
}

export interface OwnerContext {
  database: DatabaseSync
  owner?: OwnerOptions
  now: () => number
  secureCookies?: boolean
}

export interface AuthenticatedOwnerSession {
  idHash: string
  createdAt: number
  absoluteExpiresAt: number
  lastSeenAt: number
}

interface OwnerSessionRow {
  id_hash: string
  created_at: number
  absolute_expires_at: number
  last_seen_at: number
}

declare module 'fastify' {
  interface FastifyRequest {
    ownerSession: AuthenticatedOwnerSession | null
  }
}

export function hashSessionId(sessionId: string) {
  return createHash('sha256').update(sessionId).digest('hex')
}

export function createCsrfToken(idHash: string, secret: string) {
  return createHmac('sha256', secret).update(idHash).digest('hex')
}

export function createSessionId() {
  return randomBytes(32).toString('base64url')
}

export function insertOwnerSession(
  database: DatabaseSync,
  idHash: string,
  createdAt: number,
) {
  database
    .prepare(
      `INSERT INTO owner_sessions (
        id_hash, created_at, absolute_expires_at, last_seen_at
      ) VALUES (?, ?, ?, ?)`,
    )
    .run(idHash, createdAt, createdAt + absoluteSessionLifetime, createdAt)
}

export function sessionCookie(sessionId: string, secure = false) {
  return `${ownerSessionCookie}=${sessionId}; HttpOnly; SameSite=Lax; Path=/${secure ? '; Secure' : ''}`
}

export function clearedSessionCookie(secure = false) {
  return `${ownerSessionCookie}=; HttpOnly; SameSite=Lax; Path=/${secure ? '; Secure' : ''}; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`
}

function sessionIdFromCookie(cookieHeader: string | undefined) {
  if (!cookieHeader) return undefined
  for (const cookie of cookieHeader.split(';')) {
    const [name, ...valueParts] = cookie.trim().split('=')
    if (name !== ownerSessionCookie) continue
    const value = valueParts.join('=')
    if (!/^[A-Za-z0-9_-]{43}$/.test(value)) return undefined
    return value
  }
  return undefined
}

function toSession(row: OwnerSessionRow): AuthenticatedOwnerSession {
  return {
    idHash: row.id_hash,
    createdAt: row.created_at,
    absoluteExpiresAt: row.absolute_expires_at,
    lastSeenAt: row.last_seen_at,
  }
}

export function authenticateOwner(
  request: FastifyRequest,
  context: OwnerContext,
  touch: boolean,
) {
  const sessionId = sessionIdFromCookie(request.headers.cookie)
  if (!sessionId) return undefined
  const idHash = hashSessionId(sessionId)
  const row = context.database
    .prepare(
      `SELECT id_hash, created_at, absolute_expires_at, last_seen_at
       FROM owner_sessions WHERE id_hash = ?`,
    )
    .get(idHash) as OwnerSessionRow | undefined
  if (!row) return undefined

  const timestamp = context.now()
  const expiresAt = Math.min(
    row.absolute_expires_at,
    row.last_seen_at + idleSessionLifetime,
  )
  if (timestamp > expiresAt) {
    runWriterTransaction(context.database, () => {
      context.database
        .prepare('DELETE FROM owner_sessions WHERE id_hash = ?')
        .run(idHash)
    })
    return undefined
  }

  const session = toSession(row)
  if (touch && timestamp - session.lastSeenAt >= lastSeenUpdateInterval) {
    runWriterTransaction(context.database, () => {
      context.database
        .prepare('UPDATE owner_sessions SET last_seen_at = ? WHERE id_hash = ?')
        .run(timestamp, idHash)
    })
    session.lastSeenAt = timestamp
  }
  return session
}

function validCsrfToken(
  request: FastifyRequest,
  session: AuthenticatedOwnerSession,
  secret: string,
) {
  const provided = request.headers['x-csrf-token']
  if (typeof provided !== 'string' || !/^[a-f0-9]{64}$/.test(provided)) {
    return false
  }
  const expected = createCsrfToken(session.idHash, secret)
  return timingSafeEqual(
    Buffer.from(provided, 'hex'),
    Buffer.from(expected, 'hex'),
  )
}

export function rejectInvalidOrigin(reply: FastifyReply) {
  reply.code(403).send({
    error: {
      code: 'CSRF_INVALID',
      message: 'Некорректный источник запроса. Обновите страницу',
    },
  })
}

export function registerOwnerGuard(
  app: FastifyInstance,
  context: OwnerContext,
) {
  app.decorateRequest('ownerSession', null)
  app.addHook('preHandler', async (request, reply) => {
    const pathname = request.url.split('?', 1)[0]
    if (!pathname.startsWith('/api/owner/')) return

    const isLogin =
      pathname === '/api/owner/session' && request.method === 'POST'
    if (isLogin) {
      if (!context.owner)
        throw new Error('Owner authentication is not configured')
      if (
        !context.owner.allowedOrigins.includes(request.headers.origin ?? '')
      ) {
        rejectInvalidOrigin(reply)
        return
      }
      return
    }

    const isSessionRead =
      pathname === '/api/owner/session' && request.method === 'GET'
    if (!context.owner) {
      reply.code(401).send({
        error: {
          code: 'UNAUTHENTICATED',
          message: 'Требуется вход владельца',
        },
      })
      return
    }
    const session = authenticateOwner(request, context, !isSessionRead)
    if (!session) {
      reply.code(401).send({
        error: {
          code: 'UNAUTHENTICATED',
          message: 'Требуется вход владельца',
        },
      })
      return
    }
    request.ownerSession = session

    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      if (
        !context.owner!.allowedOrigins.includes(request.headers.origin ?? '')
      ) {
        rejectInvalidOrigin(reply)
        return
      }
      if (!validCsrfToken(request, session, context.owner!.csrfSecret)) {
        reply.code(403).send({
          error: {
            code: 'CSRF_INVALID',
            message: 'Некорректный CSRF-токен. Обновите страницу',
          },
        })
      }
    }
  })
}
