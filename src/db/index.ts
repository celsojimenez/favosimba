import fs from 'node:fs';
import path from 'node:path';
import {
  createClient,
  type Client,
  type InArgs,
  type ResultSet,
  type Transaction,
} from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import * as schema from './schema';

export type AppDb = LibSQLDatabase<typeof schema>;

export interface DatabaseHandle {
  client: Client;
  db: AppDb;
}

export interface SqlExecutor {
  execute(stmt: string | { sql: string; args?: InArgs }): Promise<ResultSet>;
}

export async function execSql(
  executor: SqlExecutor,
  sql: string,
  args: InArgs = [],
): Promise<ResultSet> {
  return executor.execute({ sql, args });
}

export async function queryOne<T>(
  executor: SqlExecutor,
  sql: string,
  args: InArgs = [],
): Promise<T | undefined> {
  const result = await executor.execute({ sql, args });
  return result.rows[0] as unknown as T | undefined;
}

export async function queryAll<T>(
  executor: SqlExecutor,
  sql: string,
  args: InArgs = [],
): Promise<T[]> {
  const result = await executor.execute({ sql, args });
  return result.rows as unknown as T[];
}

const MIGRATION_DIR = path.resolve(process.cwd(), 'drizzle');

function ensureLocalParentDir(url: string): void {
  if (!url.startsWith('file:')) return;
  const rawPath = url.slice('file:'.length);
  if (!rawPath || rawPath === ':memory:') return;
  const dir = path.dirname(path.resolve(rawPath));
  fs.mkdirSync(dir, { recursive: true });
}

function isLocalUrl(url: string): boolean {
  return url === ':memory:' || url.startsWith('file:');
}

export async function applyMigrations(client: Client): Promise<void> {
  await client.execute(`
    CREATE TABLE IF NOT EXISTS __schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at INTEGER NOT NULL
    );
  `);

  if (!fs.existsSync(MIGRATION_DIR)) {
    throw new Error(`No se encontró el directorio de migraciones: ${MIGRATION_DIR}`);
  }

  const files = fs
    .readdirSync(MIGRATION_DIR)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  const appliedResult = await client.execute('SELECT name FROM __schema_migrations');
  const appliedSet = new Set(
    appliedResult.rows.map((row) => String(row.name)),
  );

  for (const file of files) {
    if (appliedSet.has(file)) continue;
    const sqlContent = fs.readFileSync(path.join(MIGRATION_DIR, file), 'utf8');
    await client.executeMultiple(sqlContent);
    await execSql(
      client,
      'INSERT OR IGNORE INTO __schema_migrations (name, applied_at) VALUES (?, ?)',
      [file, Date.now()],
    );
  }
}

export interface CreateDatabaseOptions {
  url: string;
  authToken?: string;
}

export async function createDatabaseHandle(
  urlOrOptions: string | CreateDatabaseOptions,
): Promise<DatabaseHandle> {
  const url = typeof urlOrOptions === 'string' ? urlOrOptions : urlOrOptions.url;
  const authToken =
    typeof urlOrOptions === 'string'
      ? undefined
      : urlOrOptions.authToken || undefined;

  const normalizedUrl =
    url === ':memory:' || url.startsWith('file:') || url.includes('://')
      ? url
      : `file:${path.resolve(url)}`;

  ensureLocalParentDir(normalizedUrl);

  const client = createClient({
    url: normalizedUrl,
    authToken,
  });

  if (isLocalUrl(normalizedUrl)) {
    await client.execute('PRAGMA foreign_keys = ON');
    await client.execute('PRAGMA busy_timeout = 5000');
  }

  await applyMigrations(client);

  const db = drizzle(client, { schema });
  return { client, db };
}

const txQueues = new WeakMap<Client, Promise<unknown>>();

/**
 * Ejecuta una función dentro de una transacción de escritura (BEGIN IMMEDIATE)
 * de libSQL/Turso. Una cola ligera por cliente evita colisiones internas en
 * procesos concurrentes (y sobre todo en SQLite :memory: durante los tests),
 * mientras que el modo 'write' serializa escrituras entre instancias en Turso.
 */
export async function runImmediateTransaction<T>(
  client: Client,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  const previous = txQueues.get(client) ?? Promise.resolve();

  const run = async (): Promise<T> => {
    const tx = await client.transaction('write');
    try {
      const result = await fn(tx);
      await tx.commit();
      return result;
    } catch (err) {
      try {
        await tx.rollback();
      } catch {
        // La transacción puede haberse cerrado ya por error del servidor
      }
      throw err;
    } finally {
      tx.close();
    }
  };

  const next = previous.then(run, run);
  txQueues.set(
    client,
    next.then(
      () => undefined,
      () => undefined,
    ),
  );

  return next;
}

export function getDatabaseUrl(): string {
  const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
  if (tursoUrl) return tursoUrl;

  const legacyPath = process.env.DATABASE_PATH?.trim();
  if (legacyPath) {
    return legacyPath === ':memory:'
      ? ':memory:'
      : `file:${path.resolve(legacyPath)}`;
  }

  return `file:${path.resolve(process.cwd(), 'data', 'favosimba.db')}`;
}

export function getDatabaseAuthToken(): string | undefined {
  const token = process.env.TURSO_AUTH_TOKEN?.trim();
  return token ? token : undefined;
}

const globalForDb = globalThis as unknown as {
  __favosimbaDbPromise?: Promise<DatabaseHandle>;
};

export async function getDatabase(): Promise<DatabaseHandle> {
  if (!globalForDb.__favosimbaDbPromise) {
    const promise = createDatabaseHandle({
      url: getDatabaseUrl(),
      authToken: getDatabaseAuthToken(),
    }).catch((err) => {
      globalForDb.__favosimbaDbPromise = undefined;
      throw err;
    });
    globalForDb.__favosimbaDbPromise = promise;
  }

  return globalForDb.__favosimbaDbPromise;
}
