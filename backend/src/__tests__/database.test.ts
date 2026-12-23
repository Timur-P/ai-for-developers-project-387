import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../database.js'

const sourceMigrations = fileURLToPath(
  new URL('../migrations', import.meta.url),
)

let testDirectory: string
let databasePath: string
let migrationsDirectory: string

beforeEach(async () => {
  testDirectory = await mkdtemp(
    path.join(tmpdir(), 'call-calendar-migrations-'),
  )
  databasePath = path.join(testDirectory, 'calendar.sqlite')
  migrationsDirectory = path.join(testDirectory, 'migrations')
  await cp(sourceMigrations, migrationsDirectory, { recursive: true })
})

afterEach(async () => {
  await rm(testDirectory, { recursive: true, force: true })
})

describe('Файловые SQLite-миграции', () => {
  it('повторный запуск пропускает уже применённые версии', () => {
    const first = openDatabase(databasePath, migrationsDirectory)
    const applied = first
      .prepare('SELECT version, name, checksum FROM schema_migrations')
      .all()
    first.close()

    const second = openDatabase(databasePath, migrationsDirectory)
    expect(
      second
        .prepare('SELECT version, name, checksum FROM schema_migrations')
        .all(),
    ).toEqual(applied)
    expect(
      second.prepare('SELECT COUNT(*) AS count FROM meeting_types').get(),
    ).toEqual({ count: 0 })
    second.close()
  })

  it('откатывает неуспешную миграцию и позволяет применить исправленный файл', async () => {
    const migrationPath = path.join(
      migrationsDirectory,
      '006_add_deployment_password_hash.sql',
    )
    const validSql = await readFile(migrationPath, 'utf8')
    await writeFile(
      migrationPath,
      `${validSql}\nINSERT INTO missing_migration_table VALUES (1);\n`,
    )

    expect(() => openDatabase(databasePath, migrationsDirectory)).toThrow()
    const database = new DatabaseSync(databasePath, { readOnly: true })
    expect(
      database
        .prepare('SELECT version FROM schema_migrations ORDER BY version')
        .all(),
    ).toEqual([
      { version: '001' },
      { version: '002' },
      { version: '003' },
      { version: '004' },
      { version: '005' },
    ])
    database.close()

    await writeFile(migrationPath, validSql)
    const recovered = openDatabase(databasePath, migrationsDirectory)
    expect(
      recovered
        .prepare('SELECT version FROM schema_migrations ORDER BY version')
        .all(),
    ).toEqual([
      { version: '001' },
      { version: '002' },
      { version: '003' },
      { version: '004' },
      { version: '005' },
      { version: '006' },
      { version: '007' },
    ])
    recovered.close()
  })

  it('обнаруживает изменение контрольной суммы применённого файла', async () => {
    const database = openDatabase(databasePath, migrationsDirectory)
    database.close()
    const migrationPath = path.join(
      migrationsDirectory,
      '001_create_meeting_types.sql',
    )
    await writeFile(
      migrationPath,
      `${await readFile(migrationPath, 'utf8')}\n-- changed after apply\n`,
    )

    expect(() => openDatabase(databasePath, migrationsDirectory)).toThrow(
      'Migration 001 checksum does not match',
    )
  })
})
