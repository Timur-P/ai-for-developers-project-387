import Fastify from 'fastify'
import type { FastifyInstance } from 'fastify'
import cors from '@fastify/cors'
import staticPlugin from '@fastify/static'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { openDatabase } from './database.js'
import { registerApiContract } from './apiContract.js'
import { resolveOwnerOptions, validateAppOrigin } from './config.js'
import { healthRoutes } from './routes/health.js'
import { meetingTypeRoutes } from './routes/meetingTypes.js'
import { registerOwnerGuard, type OwnerOptions } from './ownerAuth.js'
import { ownerSessionRoutes } from './routes/ownerSession.js'
import { availabilityRoutes } from './routes/availability.js'
import { ownerMeetingTypeRoutes } from './routes/ownerMeetingTypes.js'
import { bookingRoutes } from './routes/bookings.js'
import { ownerBookingRoutes } from './routes/ownerBookings.js'

interface BuildAppOptions {
  databasePath?: string
  logger?: boolean
  now?: () => number
  owner?: OwnerOptions
  nodeEnv?: string
  appOrigin?: string
  trustProxy?: boolean
  registerRoutes?: (app: FastifyInstance) => void
}

export async function buildApp(options: BuildAppOptions = {}) {
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV ?? 'development'
  const appOrigin = validateAppOrigin(
    options.appOrigin ?? process.env.APP_ORIGIN,
    nodeEnv,
  )
  const owner = resolveOwnerOptions(options.owner, nodeEnv, appOrigin)
  const production = nodeEnv === 'production'
  const app = Fastify({
    logger: options.logger ?? true,
    bodyLimit: 64 * 1024,
    trustProxy: options.trustProxy ?? process.env.TRUST_PROXY === 'true',
    ajv: { customOptions: { removeAdditional: false } },
  })
  const database = openDatabase(options.databasePath)
  const frontendDist =
    process.env.FRONTEND_DIST ??
    path.join(import.meta.dirname, '../../frontend/dist')
  const spaIndexPath = path.join(frontendDist, 'index.html')
  registerApiContract(app, existsSync(spaIndexPath) ? spaIndexPath : undefined)
  if (production) {
    app.addHook('onRequest', async (request, reply) => {
      if (request.protocol !== 'https') {
        const target = new URL(request.raw.url ?? '/', appOrigin)
        reply.code(308).header('Location', target.href).send()
      }
    })
    app.addHook('onSend', async (_request, reply) => {
      reply.header(
        'Strict-Transport-Security',
        'max-age=31536000; includeSubDomains',
      )
    })
  }
  app.addHook('onClose', async () => {
    database.close()
  })

  await app.register(cors, {
    origin: owner?.allowedOrigins ?? [
      'http://localhost:5173',
      'http://127.0.0.1:5173',
    ],
    credentials: true,
  })
  if (existsSync(frontendDist)) {
    app.register(staticPlugin, { root: frontendDist, prefix: '/' })
  }
  app.register(healthRoutes)
  app.register(meetingTypeRoutes, {
    database,
    now: options.now ?? Date.now,
  })
  registerOwnerGuard(app, {
    database,
    owner,
    now: options.now ?? Date.now,
    secureCookies: production,
  })
  app.register(ownerSessionRoutes, {
    database,
    owner,
    now: options.now ?? Date.now,
    secureCookies: production,
  })
  app.register(availabilityRoutes, database)
  app.register(ownerMeetingTypeRoutes, {
    database,
    now: options.now ?? Date.now,
  })
  app.register(bookingRoutes, {
    database,
    now: options.now ?? Date.now,
  })
  app.register(ownerBookingRoutes, {
    database,
    now: options.now ?? Date.now,
  })
  options.registerRoutes?.(app)

  await app.ready()
  return app
}
