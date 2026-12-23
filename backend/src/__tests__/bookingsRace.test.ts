import { fork, type ChildProcess } from 'node:child_process'
import { Algorithm, hashSync } from '@node-rs/argon2'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { replaceAvailability } from '../availability.js'
import { openDatabase } from '../database.js'

const meetingTypeId = '00000000-0000-4000-8000-000000000001'
const ownerPassword = 'race-owner-password'
const ownerPasswordHash = hashSync(ownerPassword, {
  algorithm: Algorithm.Argon2id,
})
const raceServerPath = fileURLToPath(
  new URL('./bookingRaceServer.ts', import.meta.url),
)

interface RaceControl {
  beforeBegin?: boolean
  beforeCommit?: boolean
  beginBusy?: 'once' | 'always'
  commitBusy?: 'once' | 'always'
  disableProtection?: boolean
}

interface RaceServer {
  id: string
  child: ChildProcess
  origin: string
}

interface BookingPayload {
  meetingTypeId: string
  startAt: string
  expectedDurationMinutes: number
  guest: {
    name: string
    phone: string
    email?: string | null
    comment?: string | null
  }
}

let testDirectory: string
let databasePath: string
let servers: RaceServer[] = []
let blockers: DatabaseSync[] = []
let controlSequence = 0

function bookingPayload(
  name: string,
  startAt = '2027-01-01T09:00:00.000Z',
): BookingPayload {
  return {
    meetingTypeId,
    startAt,
    expectedDurationMinutes: 30,
    guest: { name, phone: '+79991234567' },
  }
}

function gatePath(
  server: RaceServer,
  event: string,
  occurrence: number,
  extension: 'ready' | 'release',
) {
  return path.join(
    testDirectory,
    `${server.id}-${event}-${occurrence}.${extension}`,
  )
}

async function waitForFile(file: string, server: RaceServer) {
  const deadline = Date.now() + 20_000
  while (!existsSync(file)) {
    if (server.child.exitCode !== null || server.child.signalCode !== null) {
      throw new Error(`${server.id} exited while waiting for ${file}`)
    }
    if (Date.now() >= deadline) {
      throw new Error(`Timed out waiting for race barrier ${file}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

async function waitForGate(server: RaceServer, event: string, occurrence = 1) {
  await waitForFile(gatePath(server, event, occurrence, 'ready'), server)
}

function releaseGate(server: RaceServer, event: string, occurrence = 1) {
  writeFileSync(gatePath(server, event, occurrence, 'release'), 'release')
}

function hasAttempt(
  server: RaceServer,
  event: 'begin' | 'commit',
  occurrence: number,
) {
  return existsSync(
    path.join(testDirectory, `${server.id}-${event}-${occurrence}.attempt`),
  )
}

async function startServer(id: string): Promise<RaceServer> {
  const child = fork(raceServerPath, [], {
    execArgv: ['--import', 'tsx'],
    env: {
      ...process.env,
      BOOKING_RACE_DATABASE: databasePath,
      BOOKING_RACE_CONTROL: testDirectory,
      BOOKING_RACE_SERVER: id,
      OWNER_LOGIN: 'owner',
      OWNER_PASSWORD_HASH: ownerPasswordHash,
      CSRF_SECRET: 'race-csrf-secret-with-at-least-256-bits',
    },
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  })
  try {
    const port = await new Promise<number>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error(`${id} startup timed out`)),
        10_000,
      )
      const cleanup = () => {
        clearTimeout(timeout)
        child.off('error', onError)
        child.off('exit', onExit)
        child.off('message', onMessage)
      }
      const onError = (error: Error) => {
        cleanup()
        reject(error)
      }
      const onExit = (code: number | null) => {
        cleanup()
        reject(new Error(`${id} exited with ${code}`))
      }
      const onMessage = (message: unknown) => {
        if (
          typeof message !== 'object' ||
          message === null ||
          !('type' in message) ||
          message.type !== 'ready' ||
          !('port' in message) ||
          typeof message.port !== 'number'
        ) {
          return
        }
        cleanup()
        resolve(message.port)
      }
      child.once('error', onError)
      child.once('exit', onExit)
      child.on('message', onMessage)
    })
    return { id, child, origin: `http://127.0.0.1:${port}` }
  } catch (error) {
    child.kill('SIGKILL')
    await waitForExit(child, 1_000)
    throw error
  }
}

async function setControl(server: RaceServer, control: RaceControl) {
  const id = ++controlSequence
  const acknowledged = new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error(`${server.id} control setup timed out`)),
      5_000,
    )
    const onMessage = (message: unknown) => {
      if (
        typeof message !== 'object' ||
        message === null ||
        !('type' in message) ||
        message.type !== 'controlReady' ||
        !('id' in message) ||
        message.id !== id
      ) {
        return
      }
      clearTimeout(timeout)
      server.child.off('message', onMessage)
      resolve()
    }
    server.child.on('message', onMessage)
  })
  server.child.send({ type: 'control', id, control })
  await acknowledged
}

async function startServers() {
  servers = [await startServer('a')]
  servers.push(await startServer('b'))
  return servers
}

function waitForExit(child: ChildProcess, timeoutMs: number) {
  return new Promise<boolean>((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve(true)
      return
    }
    const timeout = setTimeout(() => {
      child.off('exit', onExit)
      resolve(false)
    }, timeoutMs)
    const onExit = () => {
      clearTimeout(timeout)
      resolve(true)
    }
    child.once('exit', onExit)
  })
}

async function stopServer({ child }: RaceServer) {
  if (child.exitCode !== null || child.signalCode !== null) return
  try {
    child.send('stop')
  } catch {
    child.kill('SIGTERM')
  }
  if (await waitForExit(child, 1_000)) return
  child.kill('SIGTERM')
  if (await waitForExit(child, 1_000)) return
  child.kill('SIGKILL')
  await waitForExit(child, 1_000)
}

function seedCalendar() {
  const database = openDatabase(databasePath)
  database
    .prepare(
      `INSERT INTO meeting_types (
        id, name, description, duration_minutes, status, created_at
      ) VALUES (?, ?, ?, ?, 'active', ?)`,
    )
    .run(
      meetingTypeId,
      'Знакомство',
      'Обсудим задачу.',
      30,
      Date.parse('2026-01-01T00:00:00.000Z'),
    )
  replaceAvailability(database, {
    timeZone: 'UTC',
    weeklyWorkingHours: [{ weekday: 5, startMinute: 540, endMinute: 720 }],
    unavailabilityPeriods: [],
  })
  database.close()
}

function postBooking(
  server: RaceServer,
  payload: BookingPayload,
  idempotencyKey: string,
) {
  return fetch(`${server.origin}/api/bookings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(payload),
  })
}

async function loginOwner(server: RaceServer) {
  const response = await fetch(`${server.origin}/api/owner/session`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'http://localhost:3000',
    },
    body: JSON.stringify({ login: 'owner', password: ownerPassword }),
  })
  expect(response.status).toBe(200)
  const cookie = response.headers.get('set-cookie')?.split(';', 1)[0]
  expect(cookie).toMatch(/^owner_session=/)
  const body = await response.json()
  return { cookie: cookie!, csrfToken: body.csrfToken as string }
}

function deleteMeetingType(
  server: RaceServer,
  session: { cookie: string; csrfToken: string },
) {
  return fetch(`${server.origin}/api/owner/meeting-types/${meetingTypeId}`, {
    method: 'DELETE',
    headers: {
      Cookie: session.cookie,
      Origin: 'http://localhost:3000',
      'X-CSRF-Token': session.csrfToken,
    },
  })
}

function readRows<T>(sql: string) {
  const database = new DatabaseSync(databasePath, { readOnly: true })
  try {
    return database.prepare(sql).all() as T[]
  } finally {
    database.close()
  }
}

beforeEach(() => {
  testDirectory = mkdtempSync(path.join(tmpdir(), 'call-calendar-race-'))
  databasePath = path.join(testDirectory, 'calendar.sqlite')
  seedCalendar()
})

afterEach(async () => {
  try {
    await Promise.all(servers.map(stopServer))
  } finally {
    servers = []
    for (const blocker of blockers) {
      if (blocker.isOpen) blocker.close()
    }
    blockers = []
    await rm(testDirectory, { recursive: true, force: true })
  }
})

describe('POST /api/bookings independent HTTP processes', () => {
  it('после общего BEGIN-барьера оставляет одну строку для пересекающихся разных бронирований', async () => {
    const [first, second] = await startServers()
    await Promise.all([
      setControl(first, { beforeBegin: true }),
      setControl(second, { beforeBegin: true }),
    ])
    const requests = [
      postBooking(first, bookingPayload('Первый гость'), 'overlap-a'),
      postBooking(
        second,
        bookingPayload('Второй гость', '2027-01-01T09:15:00.000Z'),
        'overlap-b',
      ),
    ]
    await Promise.all([
      waitForGate(first, 'beforeBegin'),
      waitForGate(second, 'beforeBegin'),
    ])
    releaseGate(first, 'beforeBegin')
    releaseGate(second, 'beforeBegin')

    const responses = await Promise.all(requests)
    expect(responses.map((response) => response.status).sort()).toEqual([
      201, 409,
    ])
    const bodies = await Promise.all(
      responses.map((response) => response.json()),
    )
    const conflict = bodies.find((body) => body.error?.code === 'SLOT_CONFLICT')
    expect(conflict).toBeDefined()

    const bookings = readRows<{
      guest_name: string
      starts_at: number
      ends_at: number
      status: string
    }>('SELECT guest_name, starts_at, ends_at, status FROM bookings')
    expect(bookings).toHaveLength(1)
    expect(bookings[0]).toMatchObject({
      guest_name: responses[0].status === 201 ? 'Первый гость' : 'Второй гость',
      status: 'confirmed',
    })
    expect(bookings[0].starts_at).toBeLessThan(bookings[0].ends_at)
    expect(readRows('SELECT key FROM idempotency_records')).toEqual([
      { key: responses[0].status === 201 ? 'overlap-a' : 'overlap-b' },
    ])
    expect(readRows('SELECT token_hash FROM confirmation_tokens')).toHaveLength(
      1,
    )
  }, 30_000)

  it('negative control без writer-защиты создаёт два пересекающихся бронирования', async () => {
    const [first, second] = await startServers()
    await Promise.all([
      setControl(first, { disableProtection: true }),
      setControl(second, { disableProtection: true }),
    ])
    const requests = [
      postBooking(first, bookingPayload('Первый гость'), 'negative-a'),
      postBooking(
        second,
        bookingPayload('Второй гость', '2027-01-01T09:15:00.000Z'),
        'negative-b',
      ),
    ]
    await Promise.all([
      waitForGate(first, 'beforeInsert'),
      waitForGate(second, 'beforeInsert'),
    ])
    releaseGate(first, 'beforeInsert')
    releaseGate(second, 'beforeInsert')

    const responses = await Promise.all(requests)
    expect(responses.map((response) => response.status)).toEqual([201, 201])
    expect(readRows('SELECT guest_name FROM bookings')).toHaveLength(2)
    expect(readRows('SELECT key FROM idempotency_records')).toHaveLength(2)
  }, 30_000)

  it('атомарно создаёт одну запись для одинаковых идемпотентных запросов', async () => {
    const [first, second] = await startServers()
    await Promise.all([
      setControl(first, { beforeBegin: true }),
      setControl(second, { beforeBegin: true }),
    ])
    const payload = bookingPayload('Ада Лавлейс')
    const requests = [first, second].map((server) =>
      postBooking(server, payload, 'shared-race-key'),
    )
    await Promise.all([
      waitForGate(first, 'beforeBegin'),
      waitForGate(second, 'beforeBegin'),
    ])
    releaseGate(first, 'beforeBegin')
    releaseGate(second, 'beforeBegin')

    const responses = await Promise.all(requests)
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 201,
    ])
    const confirmations = await Promise.all(
      responses.map((response) => response.json()),
    )
    expect(confirmations[0].booking).toEqual(confirmations[1].booking)
    expect(confirmations[0].confirmationToken).not.toBe(
      confirmations[1].confirmationToken,
    )
    for (const { confirmationToken } of confirmations) {
      const confirmation = await fetch(
        `${first.origin}/api/confirmations/${confirmationToken}`,
      )
      expect(confirmation.status).toBe(200)
    }

    expect(readRows('SELECT guest_name, guest_phone FROM bookings')).toEqual([
      { guest_name: 'Ада Лавлейс', guest_phone: '+79991234567' },
    ])
    expect(readRows('SELECT key FROM idempotency_records')).toEqual([
      { key: 'shared-race-key' },
    ])
    expect(readRows('SELECT token_hash FROM confirmation_tokens')).toHaveLength(
      2,
    )
  }, 30_000)

  it('отклоняет другой payload с тем же ключом без второй записи', async () => {
    const [first, second] = await startServers()
    await Promise.all([
      setControl(first, { beforeBegin: true }),
      setControl(second, { beforeBegin: true }),
    ])
    const requests = [
      postBooking(first, bookingPayload('Первый гость'), 'payload-race-key'),
      postBooking(second, bookingPayload('Другой гость'), 'payload-race-key'),
    ]
    await Promise.all([
      waitForGate(first, 'beforeBegin'),
      waitForGate(second, 'beforeBegin'),
    ])
    releaseGate(first, 'beforeBegin')
    releaseGate(second, 'beforeBegin')

    const responses = await Promise.all(requests)
    expect(responses.map((response) => response.status).sort()).toEqual([
      201, 409,
    ])
    const bodies = await Promise.all(
      responses.map((response) => response.json()),
    )
    expect(
      bodies.find((body) => body.error?.code === 'IDEMPOTENCY_KEY_CONFLICT'),
    ).toBeDefined()

    const bookings = readRows<{ guest_name: string }>(
      'SELECT guest_name FROM bookings',
    )
    expect(bookings).toEqual([
      {
        guest_name:
          responses[0].status === 201 ? 'Первый гость' : 'Другой гость',
      },
    ])
    expect(readRows('SELECT key FROM idempotency_records')).toEqual([
      { key: 'payload-race-key' },
    ])
    expect(readRows('SELECT token_hash FROM confirmation_tokens')).toHaveLength(
      1,
    )
  }, 30_000)

  it('сериализует удаление типа и бронирование без частичных строк', async () => {
    const [owner, guest] = await startServers()
    const session = await loginOwner(owner)
    await Promise.all([
      setControl(owner, { beforeBegin: true }),
      setControl(guest, { beforeBegin: true }),
    ])
    const requests = [
      deleteMeetingType(owner, session),
      postBooking(guest, bookingPayload('Гость'), 'delete-race-key'),
    ] as const
    await Promise.all([
      waitForGate(owner, 'beforeBegin'),
      waitForGate(guest, 'beforeBegin'),
    ])
    releaseGate(owner, 'beforeBegin')
    releaseGate(guest, 'beforeBegin')

    const [deletion, booking] = await Promise.all(requests)
    const bookingBody = await booking.json()
    if (deletion.status === 204) {
      expect(booking.status).toBe(404)
      expect(bookingBody.error.code).toBe('MEETING_TYPE_NOT_FOUND')
      expect(readRows('SELECT id FROM meeting_types')).toEqual([])
      expect(readRows('SELECT id FROM bookings')).toEqual([])
      expect(readRows('SELECT key FROM idempotency_records')).toEqual([])
      expect(readRows('SELECT token_hash FROM confirmation_tokens')).toEqual([])
    } else {
      expect(deletion.status).toBe(409)
      expect((await deletion.json()).error.code).toBe(
        'MEETING_TYPE_HAS_BOOKINGS',
      )
      expect(booking.status).toBe(201)
      expect(readRows('SELECT id FROM meeting_types')).toEqual([
        { id: meetingTypeId },
      ])
      expect(readRows('SELECT guest_name FROM bookings')).toEqual([
        { guest_name: 'Гость' },
      ])
      expect(readRows('SELECT key FROM idempotency_records')).toEqual([
        { key: 'delete-race-key' },
      ])
      expect(
        readRows('SELECT token_hash FROM confirmation_tokens'),
      ).toHaveLength(1)
    }
  }, 30_000)

  it('после busy до фиксации повторяет операцию и заново читает идемпотентность', async () => {
    const [first, second] = await startServers()
    await setControl(first, { beginBusy: 'once' })
    await setControl(second, {})
    const blocker = new DatabaseSync(databasePath, {
      enableForeignKeyConstraints: true,
      timeout: 0,
    })
    blockers.push(blocker)
    blocker.exec('BEGIN IMMEDIATE')
    const payload = bookingPayload('Гость после busy')
    const firstRequest = postBooking(first, payload, 'busy-read-key')
    await waitForGate(first, 'beginBusy')
    blocker.exec('ROLLBACK')
    blocker.close()

    const secondResponse = await postBooking(second, payload, 'busy-read-key')
    expect(secondResponse.status).toBe(201)
    const secondBody = await secondResponse.json()
    releaseGate(first, 'beginBusy')
    const firstResponse = await firstRequest
    expect(firstResponse.status).toBe(200)
    const firstBody = await firstResponse.json()
    expect(firstBody.booking).toEqual(secondBody.booking)
    expect(firstBody.confirmationToken).not.toBe(secondBody.confirmationToken)

    expect(readRows('SELECT guest_name FROM bookings')).toEqual([
      { guest_name: 'Гость после busy' },
    ])
    expect(readRows('SELECT key FROM idempotency_records')).toEqual([
      { key: 'busy-read-key' },
    ])
    expect(readRows('SELECT token_hash FROM confirmation_tokens')).toHaveLength(
      2,
    )
  }, 30_000)

  it('при busy на COMMIT повторяет только фиксацию', async () => {
    const server = await startServer('a')
    servers = [server]
    await setControl(server, {
      beforeCommit: true,
      commitBusy: 'once',
    })
    const request = postBooking(
      server,
      bookingPayload('Гость на COMMIT'),
      'commit-retry-key',
    )
    await waitForGate(server, 'beforeCommit')
    const reader = new DatabaseSync(databasePath, {
      enableForeignKeyConstraints: true,
      timeout: 0,
    })
    blockers.push(reader)
    reader.exec('BEGIN')
    expect(
      reader.prepare('SELECT COUNT(*) AS count FROM bookings').get(),
    ).toEqual({ count: 0 })
    releaseGate(server, 'beforeCommit')
    await waitForGate(server, 'commitBusy')
    reader.exec('ROLLBACK')
    reader.close()
    releaseGate(server, 'commitBusy')

    const response = await request
    expect(response.status).toBe(201)
    expect(hasAttempt(server, 'begin', 2)).toBe(false)
    expect(hasAttempt(server, 'commit', 2)).toBe(true)
    expect(readRows('SELECT guest_name FROM bookings')).toEqual([
      { guest_name: 'Гость на COMMIT' },
    ])
    expect(readRows('SELECT key FROM idempotency_records')).toEqual([
      { key: 'commit-retry-key' },
    ])
    expect(readRows('SELECT token_hash FROM confirmation_tokens')).toHaveLength(
      1,
    )
  }, 30_000)

  it('после исчерпания COMMIT retry откатывает все строки и возвращает 503', async () => {
    const server = await startServer('a')
    servers = [server]
    await setControl(server, {
      beforeCommit: true,
      commitBusy: 'always',
    })
    const request = postBooking(
      server,
      bookingPayload('Гость с rollback'),
      'commit-rollback-key',
    )
    await waitForGate(server, 'beforeCommit')
    const reader = new DatabaseSync(databasePath, {
      enableForeignKeyConstraints: true,
      timeout: 0,
    })
    blockers.push(reader)
    reader.exec('BEGIN')
    reader.prepare('SELECT COUNT(*) FROM bookings').get()
    releaseGate(server, 'beforeCommit')
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await waitForGate(server, 'commitBusy', attempt)
      releaseGate(server, 'commitBusy', attempt)
    }

    const response = await request
    expect(response.status).toBe(503)
    expect(response.headers.get('retry-after')).toBe('1')
    expect((await response.json()).error.code).toBe('TEMPORARY_UNAVAILABLE')
    expect(hasAttempt(server, 'begin', 1)).toBe(true)
    expect(hasAttempt(server, 'begin', 2)).toBe(false)
    expect(hasAttempt(server, 'commit', 3)).toBe(true)
    expect(hasAttempt(server, 'commit', 4)).toBe(false)
    reader.exec('ROLLBACK')
    reader.close()
    expect(readRows('SELECT id FROM bookings')).toEqual([])
    expect(readRows('SELECT key FROM idempotency_records')).toEqual([])
    expect(readRows('SELECT token_hash FROM confirmation_tokens')).toEqual([])
  }, 30_000)
})
