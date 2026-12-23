import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { buildApp } from '../app.js'

interface RaceControl {
  beforeBegin?: boolean
  beforeCommit?: boolean
  beginBusy?: 'once' | 'always'
  commitBusy?: 'once' | 'always'
  disableProtection?: boolean
}

const databasePath = process.env.BOOKING_RACE_DATABASE
const controlDirectory = process.env.BOOKING_RACE_CONTROL
const serverId = process.env.BOOKING_RACE_SERVER
if (!databasePath) throw new Error('BOOKING_RACE_DATABASE is required')
if (!controlDirectory) throw new Error('BOOKING_RACE_CONTROL is required')
if (!serverId) throw new Error('BOOKING_RACE_SERVER is required')
const barrierDirectory = controlDirectory

let control: RaceControl = {}
let beginAttempts = 0
let commitAttempts = 0
let beginBusyAttempts = 0
let commitBusyAttempts = 0
let trackAttempts = false

function isBusy(error: unknown) {
  if (typeof error !== 'object' || error === null) return false
  const errcode = 'errcode' in error ? Number(error.errcode) : undefined
  const message = 'message' in error ? String(error.message) : ''
  return (
    errcode === 5 ||
    errcode === 6 ||
    message.includes('SQLITE_BUSY') ||
    message.includes('SQLITE_LOCKED') ||
    message.includes('database is locked')
  )
}

function gate(event: string, occurrence: number) {
  const base = path.join(barrierDirectory, `${serverId}-${event}-${occurrence}`)
  writeFileSync(`${base}.ready`, String(process.pid))
  const deadline = Date.now() + 20_000
  while (!existsSync(`${base}.release`)) {
    if (Date.now() >= deadline) {
      throw new Error(`Race barrier timed out: ${base}`)
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5)
  }
  readFileSync(`${base}.release`)
}

function shouldPauseOnBusy(
  setting: 'once' | 'always' | undefined,
  occurrence: number,
) {
  return setting === 'always' || (setting === 'once' && occurrence === 1)
}

const originalExec = DatabaseSync.prototype.exec
DatabaseSync.prototype.exec = function (sql) {
  if (
    control.disableProtection &&
    (sql === 'BEGIN IMMEDIATE' || sql === 'COMMIT' || sql === 'ROLLBACK')
  ) {
    return
  }
  if (sql !== 'BEGIN IMMEDIATE' && sql !== 'COMMIT') {
    return originalExec.call(this, sql)
  }

  const isBegin = sql === 'BEGIN IMMEDIATE'
  const attempt = isBegin ? ++beginAttempts : ++commitAttempts
  if (trackAttempts) {
    writeFileSync(
      path.join(
        barrierDirectory,
        `${serverId}-${isBegin ? 'begin' : 'commit'}-${attempt}.attempt`,
      ),
      String(process.pid),
    )
  }
  const before = isBegin ? control.beforeBegin : control.beforeCommit
  if (before && attempt === 1) {
    gate(isBegin ? 'beforeBegin' : 'beforeCommit', attempt)
  }

  try {
    return originalExec.call(this, sql)
  } catch (error) {
    if (isBusy(error)) {
      const occurrence = isBegin ? ++beginBusyAttempts : ++commitBusyAttempts
      const setting = isBegin ? control.beginBusy : control.commitBusy
      if (shouldPauseOnBusy(setting, occurrence)) {
        gate(isBegin ? 'beginBusy' : 'commitBusy', occurrence)
      }
    }
    throw error
  }
}

const originalPrepare = DatabaseSync.prototype.prepare
DatabaseSync.prototype.prepare = function (sql) {
  const statement = originalPrepare.call(this, sql)
  if (!control.disableProtection || !sql.includes('INSERT INTO bookings')) {
    return statement
  }
  const originalRun = statement.run
  Object.defineProperty(statement, 'run', {
    value: (...args: unknown[]) => {
      gate('beforeInsert', 1)
      return Reflect.apply(originalRun, statement, args)
    },
  })
  return statement
}

const app = await buildApp({
  databasePath,
  logger: false,
  now: () => Date.parse('2027-01-01T08:00:00.000Z'),
})
beginAttempts = 0
commitAttempts = 0
beginBusyAttempts = 0
commitBusyAttempts = 0
trackAttempts = true
await app.listen({ host: '127.0.0.1', port: 0 })

const address = app.server.address()
if (!address || typeof address === 'string') {
  throw new Error('HTTP race server did not bind a TCP port')
}
process.send?.({ type: 'ready', port: address.port })

process.on('message', (message: unknown) => {
  if (message === 'stop') {
    app.close().then(() => process.exit(0))
    return
  }
  if (typeof message !== 'object' || message === null) return
  if (!('type' in message) || message.type !== 'control') return
  if (!('id' in message) || typeof message.id !== 'number') return
  if (!('control' in message) || typeof message.control !== 'object') return
  control = message.control as RaceControl
  beginAttempts = 0
  commitAttempts = 0
  beginBusyAttempts = 0
  commitBusyAttempts = 0
  process.send?.({ type: 'controlReady', id: message.id })
})
