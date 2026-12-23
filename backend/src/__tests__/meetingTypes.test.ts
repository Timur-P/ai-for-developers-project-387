import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'
import { openDatabase } from '../database.js'

let testDirectory: string

beforeEach(async () => {
  testDirectory = await mkdtemp(path.join(tmpdir(), 'call-calendar-'))
})

afterEach(async () => {
  await rm(testDirectory, { recursive: true, force: true })
})

describe('GET /api/meeting-types', () => {
  it('возвращает пустой каталог из новой файловой SQLite', async () => {
    const app = await buildApp({
      databasePath: path.join(testDirectory, 'calendar.sqlite'),
      logger: false,
    })

    try {
      const response = await app.inject({
        method: 'GET',
        url: '/api/meeting-types',
      })

      expect(response.statusCode).toBe(200)
      expect(response.headers['cache-control']).toBe('no-store')
      expect(response.json()).toEqual({ items: [] })
    } finally {
      await app.close()
    }
  })

  it('возвращает только активные типы в стабильном порядке создания', async () => {
    const databasePath = path.join(testDirectory, 'calendar.sqlite')
    const database = openDatabase(databasePath)
    const insert = database.prepare(`
      INSERT INTO meeting_types (
        id, name, description, duration_minutes, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `)
    insert.run(
      '00000000-0000-4000-8000-00000000000b',
      'Поздняя встреча',
      'Создана позже остальных.',
      60,
      'active',
      Date.parse('2026-01-02T00:00:00.000Z'),
    )
    insert.run(
      '00000000-0000-4000-8000-000000000000',
      'Архивная встреча',
      'Не должна попасть в каталог.',
      15,
      'archived',
      Date.parse('2025-12-31T00:00:00.000Z'),
    )
    insert.run(
      '00000000-0000-4000-8000-00000000000c',
      'Вторая встреча',
      'Имеет ту же дату создания.',
      45,
      'active',
      Date.parse('2026-01-01T00:00:00.000Z'),
    )
    insert.run(
      '00000000-0000-4000-8000-00000000000a',
      'Первая встреча',
      'Полное описание первой встречи.',
      30,
      'active',
      Date.parse('2026-01-01T00:00:00.000Z'),
    )
    database.close()

    const app = await buildApp({ databasePath, logger: false })

    try {
      const response = await app.inject({
        method: 'GET',
        url: '/api/meeting-types',
      })

      expect(response.statusCode).toBe(200)
      expect(response.json()).toEqual({
        items: [
          {
            id: '00000000-0000-4000-8000-00000000000a',
            name: 'Первая встреча',
            description: 'Полное описание первой встречи.',
            durationMinutes: 30,
            createdAt: '2026-01-01T00:00:00.000Z',
            hasAvailableSlots: false,
          },
          {
            id: '00000000-0000-4000-8000-00000000000c',
            name: 'Вторая встреча',
            description: 'Имеет ту же дату создания.',
            durationMinutes: 45,
            createdAt: '2026-01-01T00:00:00.000Z',
            hasAvailableSlots: false,
          },
          {
            id: '00000000-0000-4000-8000-00000000000b',
            name: 'Поздняя встреча',
            description: 'Создана позже остальных.',
            durationMinutes: 60,
            createdAt: '2026-01-02T00:00:00.000Z',
            hasAvailableSlots: false,
          },
        ],
      })
    } finally {
      await app.close()
    }
  })
})
