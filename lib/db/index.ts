import { mkdir } from 'node:fs/promises'
import { SCHEMA } from './schema'

type Row = Record<string, unknown>

export interface Db {
  query<T = Row>(sql: string, params?: unknown[]): Promise<T[]>
}

async function connect(): Promise<Db> {
  const url = process.env.DATABASE_URL?.trim()
  if (url) {
    const { Pool } = await import('pg')
    const pool = new Pool({ connectionString: url, max: 3, idleTimeoutMillis: 10_000 })
    // Without a listener, a dropped idle connection would crash the process.
    pool.on('error', (err) => console.error(JSON.stringify({ level: 'error', event: 'db_idle_error', error: err.message })))
    await pool.query(SCHEMA)
    return { query: async <T>(sql: string, params?: unknown[]) => (await pool.query(sql, params)).rows as T[] }
  }

  // Vercel's disk is wiped between requests, so a local database would lose every chat.
  if (process.env.VERCEL) throw new Error('DATABASE_URL is not set')

  const { PGlite } = await import('@electric-sql/pglite')
  const dir = process.env.PGLITE_DIR ?? '.data/pglite'
  if (!dir.startsWith('memory://')) await mkdir(dir, { recursive: true })
  const db = new PGlite(dir)
  await db.exec(SCHEMA)
  return { query: async <T>(sql: string, params?: unknown[]) => (await db.query(sql, params)).rows as T[] }
}

// Kept on globalThis so hot reloads in development don't open it twice.
const store = globalThis as unknown as { saarthiDb?: Promise<Db> }

export function getDb(): Promise<Db> {
  store.saarthiDb ??= connect().catch((err) => {
    store.saarthiDb = undefined
    throw err
  })
  return store.saarthiDb
}
