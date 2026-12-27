import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const wordCounters = sqliteTable(
  'word_counters',
  {
    word: text('word').primaryKey(),
    lastNumber: integer('last_number').notNull().default(0),
  },
  (table) => [
    check('chk_word_counters_non_negative', sql`${table.lastNumber} >= 0`),
  ],
);

export const usernameReservations = sqliteTable(
  'username_reservations',
  {
    id: text('id').primaryKey(),
    username: text('username').notNull(),
    word: text('word').notNull(),
    seqNumber: integer('seq_number').notNull(),
    /**
     * Hash bcrypt del PIN de 4 dígitos (string tipo VARCHAR/TEXT, nunca INT).
     * OBLIGATORIAMENTE NULL cuando la reserva expira o se confirma.
     */
    pinHash: text('pin_hash'),
    /**
     * Identificador de borrador temporal. OBLIGATORIAMENTE NULL al expirar o confirmar.
     */
    draftSessionId: text('draft_session_id'),
    status: text('status', {
      enum: ['RESERVED', 'CONFIRMED', 'EXPIRED'],
    }).notNull(),
    expiresAt: integer('expires_at').notNull(),
    releasedAt: integer('released_at'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    check('chk_reservations_seq_positive', sql`${table.seqNumber} >= 1`),
    check(
      'chk_reservations_status',
      sql`${table.status} IN ('RESERVED', 'CONFIRMED', 'EXPIRED')`,
    ),
    check(
      'chk_reservations_clean_on_release',
      sql`(
        (${table.status} = 'RESERVED' AND ${table.pinHash} IS NOT NULL AND ${table.draftSessionId} IS NOT NULL)
        OR
        (${table.status} IN ('EXPIRED', 'CONFIRMED') AND ${table.pinHash} IS NULL AND ${table.draftSessionId} IS NULL)
      )`,
    ),
    uniqueIndex('idx_reservations_active_username')
      .on(table.username)
      .where(sql`${table.status} = 'RESERVED'`),
    index('idx_reservations_status_expires').on(table.status, table.expiresAt),
    index('idx_reservations_word_expired')
      .on(table.word, table.seqNumber)
      .where(sql`${table.status} = 'EXPIRED'`),
  ],
);

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    username: text('username').notNull().unique(),
    word: text('word').notNull(),
    seqNumber: integer('seq_number').notNull(),
    /**
     * Hash bcrypt del PIN de 4 dígitos (string tipo VARCHAR/TEXT, nunca INT).
     */
    pinHash: text('pin_hash').notNull(),
    failedAttempts: integer('failed_attempts').notNull().default(0),
    lockedUntil: integer('locked_until'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    check('chk_users_seq_positive', sql`${table.seqNumber} >= 1`),
    check('chk_users_failed_non_negative', sql`${table.failedAttempts} >= 0`),
  ],
);

export const boards = sqliteTable(
  'boards',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    shareSlug: text('share_slug').notNull().unique(),
    isPublic: integer('is_public', { mode: 'boolean' }).notNull().default(false),
    theme: text('theme').notNull().default('default'),
    cols: integer('cols').notNull().default(7),
    rows: integer('rows').notNull().default(5),
    position: integer('position').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    check('chk_boards_cols_range', sql`${table.cols} BETWEEN 1 AND 20`),
    check('chk_boards_rows_range', sql`${table.rows} BETWEEN 1 AND 20`),
    index('idx_boards_user_id').on(table.userId),
  ],
);

export const tiles = sqliteTable(
  'tiles',
  {
    id: text('id').primaryKey(),
    boardId: text('board_id')
      .notNull()
      .references(() => boards.id, { onDelete: 'cascade' }),
    title: text('title').notNull().default(''),
    url: text('url').notNull(),
    iconType: text('icon_type', {
      enum: ['favicon', 'emoji', 'letter', 'url'],
    })
      .notNull()
      .default('favicon'),
    iconValue: text('icon_value').notNull().default(''),
    color: text('color').notNull().default('#334155'),
    rowIndex: integer('row_index').notNull(),
    colIndex: integer('col_index').notNull(),
    position: integer('position').notNull().default(0),
  },
  (table) => [
    check('chk_tiles_row_non_negative', sql`${table.rowIndex} >= 0`),
    check('chk_tiles_col_non_negative', sql`${table.colIndex} >= 0`),
    check(
      'chk_tiles_icon_type',
      sql`${table.iconType} IN ('favicon', 'emoji', 'letter', 'url')`,
    ),
    index('idx_tiles_board_id').on(table.boardId),
  ],
);

export type WordCounterRow = typeof wordCounters.$inferSelect;
export type UsernameReservationRow = typeof usernameReservations.$inferSelect;
export type UserRow = typeof users.$inferSelect;
export type BoardRow = typeof boards.$inferSelect;
export type TileRow = typeof tiles.$inferSelect;
