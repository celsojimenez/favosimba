import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema';

export type AppDb = BetterSQLite3Database<typeof schema>;

export interface DatabaseHandle {
  sqlite: Database.Database;
  db: AppDb;
}

const MIGRATION_DIR = path.resolve(process.cwd(), 'drizzle');

export function applyMigrations(sqlite: Database.Database): void {
  sqlite.exec(`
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

  const isApplied = sqlite.prepare(
    'SELECT 1 FROM __schema_migrations WHERE name = ?',
  );
  const markApplied = sqlite.prepare(
    'INSERT INTO __schema_migrations (name, applied_at) VALUES (?, ?)',
  );

  for (const file of files) {
    if (isApplied.get(file)) continue;
    const sqlContent = fs.readFileSync(path.join(MIGRATION_DIR, file), 'utf8');
    sqlite.transaction(() => {
      sqlite.exec(sqlContent);
      markApplied.run(file, Date.now());
    })();
  }
}

export function createDatabaseHandle(dbPath: string): DatabaseHandle {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(path.resolve(dbPath));
    fs.mkdirSync(dir, { recursive: true });
  }

  const sqlite = new Database(dbPath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('busy_timeout = 5000');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('synchronous = NORMAL');

  applyMigrations(sqlite);

  const db = drizzle(sqlite, { schema });
  return { sqlite, db };
}

/**
 * Ejecuta una función dentro de una transacción BEGIN IMMEDIATE de SQLite.
 * Serializa escritores concurrentes para garantizar cero colisiones en usernames.
 */
export function runImmediateTransaction<T>(
  sqlite: Database.Database,
  fn: () => T,
): T {
  const tx = sqlite.transaction(fn);
  return tx.immediate();
}

const globalForDb = globalThis as unknown as {
  __favosimbaDb?: DatabaseHandle;
  __favosimbaCleanupTimer?: NodeJS.Timeout;
};

export function getDatabasePath(): string {
  return process.env.DATABASE_PATH ?? path.resolve(process.cwd(), 'data', 'favosimba.db');
}

export function getDatabase(): DatabaseHandle {
  if (!globalForDb.__favosimbaDb) {
    globalForDb.__favosimbaDb = createDatabaseHandle(getDatabasePath());
  }

  // Barrido periódico cada 5 minutos en proceso Node para liberar reservas vencidas
  if (!globalForDb.__favosimbaCleanupTimer && process.env.NODE_ENV !== 'test') {
    const timer = setInterval(() => {
      try {
        const handle = globalForDb.__favosimbaDb;
        if (!handle) return;
        const now = Date.now();
        handle.sqlite
          .prepare(
            `UPDATE username_reservations
             SET status = 'EXPIRED',
                 pin_hash = NULL,
                 draft_session_id = NULL,
                 released_at = ?
             WHERE status = 'RESERVED' AND expires_at <= ?`,
          )
          .run(now, now);
      } catch (err) {
        console.error('[ttl-cleanup] Error en barrido periódico:', err);
      }
    }, 5 * 60 * 1000);
    if (typeof timer.unref === 'function') timer.unref();
    globalForDb.__favosimbaCleanupTimer = timer;
  }

  return globalForDb.__favosimbaDb;
}
