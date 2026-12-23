import type { DatabaseSync } from 'node:sqlite'

const maximumAttempts = 3

export class TemporaryUnavailableError extends Error {
  readonly status = 503
  readonly code = 'TEMPORARY_UNAVAILABLE'
  readonly retryAfter = 1

  constructor() {
    super('Хранилище временно недоступно. Повторите попытку')
  }
}

export function isSqliteBusy(error: unknown) {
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

function rollback(database: DatabaseSync) {
  try {
    database.exec('ROLLBACK')
  } catch {
    if (database.isOpen) database.close()
  }
}

export function runWriterTransaction<T>(
  database: DatabaseSync,
  operation: () => T,
): T {
  for (let attempt = 0; attempt < maximumAttempts; attempt += 1) {
    try {
      database.exec('BEGIN IMMEDIATE')
    } catch (error) {
      if (!isSqliteBusy(error)) throw error
      if (attempt === maximumAttempts - 1) {
        throw new TemporaryUnavailableError()
      }
      continue
    }

    let result: T
    try {
      result = operation()
    } catch (error) {
      rollback(database)
      if (!isSqliteBusy(error)) throw error
      if (attempt === maximumAttempts - 1) {
        throw new TemporaryUnavailableError()
      }
      continue
    }

    for (
      let commitAttempt = 0;
      commitAttempt < maximumAttempts;
      commitAttempt += 1
    ) {
      try {
        database.exec('COMMIT')
        return result
      } catch (error) {
        if (!isSqliteBusy(error)) {
          rollback(database)
          throw error
        }
        if (commitAttempt === maximumAttempts - 1) {
          rollback(database)
          throw new TemporaryUnavailableError()
        }
      }
    }
  }

  throw new Error('Writer retry loop ended unexpectedly')
}
