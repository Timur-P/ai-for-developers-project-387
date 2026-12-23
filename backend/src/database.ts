import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

interface AppliedMigration {
  version: string
  checksum: string
}

export const defaultDatabasePath = path.resolve(
  import.meta.dirname,
  '../../data/calendar.sqlite',
)

export function openDatabase(
  databasePath = defaultDatabasePath,
  migrationsDirectory = path.join(import.meta.dirname, 'migrations'),
) {
  mkdirSync(path.dirname(databasePath), { recursive: true })
  const database = new DatabaseSync(databasePath, {
    enableForeignKeyConstraints: true,
    timeout: 5000,
  })
  database.exec('PRAGMA journal_mode = DELETE')
  migrateDatabase(database, migrationsDirectory)
  return database
}

function migrateDatabase(database: DatabaseSync, migrationsDirectory: string) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      checksum TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    )
  `)

  const migrationFiles = readdirSync(migrationsDirectory)
    .filter((file) => /^\d+_.+\.sql$/.test(file))
    .sort()

  for (const file of migrationFiles) {
    const version = file.split('_')[0]
    const sql = readFileSync(path.join(migrationsDirectory, file), 'utf8')
    const checksum = createHash('sha256').update(sql).digest('hex')
    const applied = database
      .prepare(
        'SELECT version, checksum FROM schema_migrations WHERE version = ?',
      )
      .get(version) as AppliedMigration | undefined

    if (applied) {
      if (applied.checksum !== checksum) {
        throw new Error(`Migration ${version} checksum does not match`)
      }
      continue
    }

    database.exec('BEGIN IMMEDIATE')
    try {
      database.exec(sql)
      database
        .prepare(
          'INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)',
        )
        .run(version, file, checksum, Date.now())
      database.exec('COMMIT')
    } catch (error) {
      database.exec('ROLLBACK')
      throw error
    }
  }
}
