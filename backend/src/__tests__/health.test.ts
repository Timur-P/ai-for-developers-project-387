import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'

describe('GET /health', () => {
  it('поднимается и отвечает 200 на healthcheck', async () => {
    const testDirectory = await mkdtemp(path.join(tmpdir(), 'call-calendar-'))
    const app = await buildApp({
      databasePath: path.join(testDirectory, 'calendar.sqlite'),
      logger: false,
    })

    try {
      const res = await app.inject({ method: 'GET', url: '/health' })

      expect(res.statusCode).toBe(200)
      expect(JSON.parse(res.body)).toEqual({
        status: 'ok',
      })
    } finally {
      await app.close()
      await rm(testDirectory, { recursive: true, force: true })
    }
  })
})
