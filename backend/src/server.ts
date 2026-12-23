import { buildApp } from './app.js'

const app = await buildApp({ databasePath: process.env.DATABASE_PATH })
const port = Number(process.env.PORT ?? 3000)

await app.listen({ port, host: '0.0.0.0' })
