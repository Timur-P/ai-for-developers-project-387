import { test as base } from '@playwright/test'
import { Algorithm, hash } from '@node-rs/argon2'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export interface AppServer {
  baseURL: string
  databasePath: string
  ownerLogin: string
  ownerPassword: string
}

const projectRoot = process.cwd()

async function reservePort() {
  const server = createServer()
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Failed to allocate an E2E port')
  }
  const { port } = address
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()))
  })
  return port
}

export const test = base.extend<{ baseURL: string }, { appServer: AppServer }>({
  appServer: [
    async ({ playwright }, use, workerInfo) => {
      void playwright
      const temporaryDirectory = await mkdtemp(
        path.join(tmpdir(), `call-calendar-e2e-${workerInfo.workerIndex}-`),
      )
      const port = await reservePort()
      const baseURL = `http://127.0.0.1:${port}`
      const databasePath = path.join(temporaryDirectory, 'calendar.sqlite')
      const ownerLogin = 'owner-e2e'
      const ownerPassword = 'e2e-owner-password-36'
      const passwordHash = await hash(ownerPassword, {
        algorithm: Algorithm.Argon2id,
      })
      const child = spawn(process.execPath, ['backend/dist/server.js'], {
        cwd: projectRoot,
        env: {
          ...process.env,
          NODE_ENV: 'test',
          PORT: String(port),
          DATABASE_PATH: databasePath,
          FRONTEND_DIST: path.join(projectRoot, 'frontend/dist'),
          APP_ORIGIN: baseURL,
          OWNER_LOGIN: ownerLogin,
          OWNER_PASSWORD_HASH: passwordHash,
          CSRF_SECRET: 'e2e-csrf-secret-36-with-at-least-256-bits',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      let serverOutput = ''
      const captureOutput = (chunk: Buffer) => {
        serverOutput = `${serverOutput}${chunk.toString()}`.slice(-20_000)
      }
      child.stdout.on('data', captureOutput)
      child.stderr.on('data', captureOutput)

      const stopServer = async () => {
        if (child.exitCode === null && child.signalCode === null) {
          await new Promise<void>((resolve) => {
            const forceKillTimer = setTimeout(() => {
              child.kill('SIGKILL')
            }, 5_000)
            child.once('exit', () => {
              clearTimeout(forceKillTimer)
              resolve()
            })
            child.kill('SIGTERM')
          })
        }
        await rm(temporaryDirectory, { recursive: true, force: true })
      }

      try {
        const deadline = Date.now() + 20_000
        for (;;) {
          if (child.exitCode !== null || child.signalCode !== null) {
            throw new Error(`E2E server exited before startup\n${serverOutput}`)
          }
          const response = await fetch(`${baseURL}/health`).catch(
            () => undefined,
          )
          if (response?.ok) break
          if (Date.now() >= deadline) {
            throw new Error(`E2E server startup timed out\n${serverOutput}`)
          }
          await delay(100)
        }
        await use({ baseURL, databasePath, ownerLogin, ownerPassword })
      } finally {
        await stopServer()
      }
    },
    { scope: 'worker', timeout: 30_000 },
  ],
  baseURL: async ({ appServer }, use) => {
    await use(appServer.baseURL)
  },
})

export { expect } from '@playwright/test'
