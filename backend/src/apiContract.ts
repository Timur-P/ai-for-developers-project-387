import type { FastifyError, FastifyInstance } from 'fastify'
import { readFileSync } from 'node:fs'
import { TemporaryUnavailableError } from './writer.js'

export function registerApiContract(
  app: FastifyInstance,
  spaIndexPath?: string,
) {
  app.removeContentTypeParser('text/plain')

  app.addHook('onRoute', (route) => {
    if (!route.url.startsWith('/api/')) return
    route.schema ??= {}
    route.schema.querystring ??= {
      type: 'object',
      properties: {},
      additionalProperties: false,
    }
  })

  app.addHook('onSend', async (request, reply) => {
    const pathname = request.url.split('?', 1)[0]
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      reply.header('Cache-Control', 'no-store')
    }
  })

  app.setNotFoundHandler(async (request, reply) => {
    const pathname = request.url.split('?', 1)[0]
    if (
      spaIndexPath &&
      ['GET', 'HEAD'].includes(request.method) &&
      pathname !== '/api' &&
      !pathname.startsWith('/api/')
    ) {
      reply.type('text/html; charset=utf-8').send(readFileSync(spaIndexPath))
      return
    }

    reply.code(404).send({
      error: {
        code: 'NOT_FOUND',
        message: 'Ресурс не найден',
      },
    })
  })

  app.setErrorHandler(async (error: FastifyError, request, reply) => {
    if (error instanceof TemporaryUnavailableError) {
      reply
        .code(503)
        .header('Retry-After', error.retryAfter)
        .send({
          error: {
            code: error.code,
            message: error.message,
          },
        })
      return
    }

    if (
      error.code === 'FST_ERR_CTP_INVALID_JSON_BODY' ||
      error.code === 'FST_ERR_CTP_INVALID_JSON' ||
      error.code === 'FST_ERR_CTP_EMPTY_JSON_BODY'
    ) {
      reply.code(400).send({
        error: {
          code: 'MALFORMED_JSON',
          message: 'Некорректный JSON',
        },
      })
      return
    }

    if (error.code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      reply.code(413).send({
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Размер JSON не должен превышать 64 KiB',
        },
      })
      return
    }

    if (error.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') {
      reply.code(415).send({
        error: {
          code: 'UNSUPPORTED_MEDIA_TYPE',
          message: 'Ожидается JSON в кодировке UTF-8',
        },
      })
      return
    }

    if (error.validation) {
      reply.code(400).send({
        error: {
          code: 'INVALID_REQUEST',
          message: 'Некорректный запрос',
        },
      })
      return
    }

    request.log.error({ err: error }, 'Request failed')
    reply.code(500).send({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Внутренняя ошибка сервера',
      },
    })
  })
}
