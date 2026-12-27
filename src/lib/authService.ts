import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { runImmediateTransaction, type DatabaseHandle } from '@/db';
import {
  getRecycleCooldownMs,
  getReservationTtlMs,
} from './env';
import { generatePin, hashPin, verifyPin, type Pin4 } from './pin';
import { computeLoginBackoffMs } from './rateLimit';
import type { SessionPayload } from './session';
import { isCatalogWord, pickRandomWord, type CatalogWord } from './wordCatalog';

export type AuthErrorCode =
  | 'RESERVATION_NOT_FOUND'
  | 'RESERVATION_EXPIRED'
  | 'RESERVATION_ALREADY_CONFIRMED'
  | 'INVALID_CREDENTIALS'
  | 'ACCOUNT_LOCKED'
  | 'USERNAME_CONFLICT';

export class AuthServiceError extends Error {
  constructor(
    public readonly code: AuthErrorCode,
    message: string,
    public readonly httpStatus: number,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'AuthServiceError';
  }
}

export interface ReservationResult {
  reservationId: string;
  username: string;
  word: CatalogWord;
  seqNumber: number;
  pin: Pin4;
  draftSessionId: string;
  expiresAt: number;
  recycled: boolean;
}

export interface ConsolidationResult {
  userId: string;
  username: string;
  boardId: string;
  shareSlug: string;
  isPublic: boolean;
  tileCount: number;
}

export interface LoginResult {
  userId: string;
  username: string;
  word: string;
  seqNumber: number;
}

export interface TileDraftInput {
  title: string;
  url: string;
  iconType: 'favicon' | 'emoji' | 'letter' | 'url';
  iconValue: string;
  color: string;
  rowIndex: number;
  colIndex: number;
  position: number;
}

export interface BoardDraftInput {
  title: string;
  theme: string;
  cols: number;
  rows: number;
  isPublic: boolean;
  tiles: TileDraftInput[];
}

export type AuthStatusResult =
  | { state: 'anonymous' }
  | {
      state: 'reserved';
      reservationId: string;
      username: string;
      word: string;
      seqNumber: number;
      expiresAt: number;
    }
  | {
      state: 'authenticated';
      userId: string;
      username: string;
      word: string;
      seqNumber: number;
      boardCount: number;
    };

/**
 * Limpieza TTL exacta y atómica:
 * cualquier reserva vencida pasa a EXPIRED limpiando por completo pin_hash
 * y draft_session_id para que jamás se filtren al siguiente usuario.
 */
export function expireStaleReservations(
  sqlite: Database.Database,
  now: number = Date.now(),
): number {
  const result = sqlite
    .prepare(
      `UPDATE username_reservations
       SET status = 'EXPIRED',
           pin_hash = NULL,
           draft_session_id = NULL,
           released_at = ?
       WHERE status = 'RESERVED' AND expires_at <= ?`,
    )
    .run(now, now);
  return result.changes;
}

interface AllocatedUsername {
  username: string;
  word: CatalogWord;
  seqNumber: number;
  recycled: boolean;
}

/**
 * DEBE invocarse dentro de una transacción BEGIN IMMEDIATE.
 * 1. Libera reservas expiradas (limpiando pin_hash y draft_session_id).
 * 2. Busca el menor seq_number EXPIRED libre para esa palabra (respetando cooldown).
 * 3. Si no hay huecos, incrementa word_counters.last_number atómicamente.
 * 4. Verifica que el candidato no exista ni en users ni en reservas activas.
 */
function allocateUsernameTx(
  sqlite: Database.Database,
  word: CatalogWord,
  now: number,
  cooldownMs: number,
): AllocatedUsername {
  expireStaleReservations(sqlite, now);

  const recycleCutoff = now - cooldownMs;
  const expiredCandidate = sqlite
    .prepare(
      `SELECT r.id, r.seq_number
       FROM username_reservations r
       WHERE r.word = ?
         AND r.status = 'EXPIRED'
         AND (r.released_at IS NULL OR r.released_at <= ?)
         AND NOT EXISTS (
           SELECT 1 FROM users u WHERE u.username = r.username
         )
         AND NOT EXISTS (
           SELECT 1 FROM username_reservations active
           WHERE active.username = r.username AND active.status = 'RESERVED'
         )
       ORDER BY r.seq_number ASC
       LIMIT 1`,
    )
    .get(word, recycleCutoff) as { id: string; seq_number: number } | undefined;

  if (expiredCandidate) {
    // Eliminamos la fila expirada reciclada para mantener un único registro limpio
    sqlite
      .prepare('DELETE FROM username_reservations WHERE id = ?')
      .run(expiredCandidate.id);

    const seqNumber = expiredCandidate.seq_number;
    return {
      username: `${word}${seqNumber}`,
      word,
      seqNumber,
      recycled: true,
    };
  }

  const hasUser = sqlite.prepare('SELECT 1 FROM users WHERE username = ?');
  const hasActive = sqlite.prepare(
    `SELECT 1 FROM username_reservations WHERE username = ? AND status = 'RESERVED'`,
  );
  const bumpCounter = sqlite.prepare(
    `INSERT INTO word_counters (word, last_number)
     VALUES (?, 1)
     ON CONFLICT(word) DO UPDATE SET last_number = last_number + 1
     RETURNING last_number`,
  );

  // Bucle de seguridad ante datos preexistentes en users sin contador sincronizado
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const row = bumpCounter.get(word) as { last_number: number };
    const seqNumber = row.last_number;
    const candidate = `${word}${seqNumber}`;
    if (!hasUser.get(candidate) && !hasActive.get(candidate)) {
      return {
        username: candidate,
        word,
        seqNumber,
        recycled: false,
      };
    }
  }

  throw new AuthServiceError(
    'USERNAME_CONFLICT',
    'No se pudo asignar un nombre de usuario único.',
    503,
  );
}

export async function reserveUsername(
  handle: DatabaseHandle,
  opts: {
    word?: string;
    draftSessionId?: string;
    previousReservationId?: string;
    now?: number;
    ttlMs?: number;
    cooldownMs?: number;
    bcryptCost?: number;
  } = {},
): Promise<ReservationResult> {
  const now = opts.now ?? Date.now();
  const ttlMs = opts.ttlMs ?? getReservationTtlMs();
  const cooldownMs = opts.cooldownMs ?? getRecycleCooldownMs();

  const chosenWord: CatalogWord =
    opts.word && isCatalogWord(opts.word) ? opts.word : pickRandomWord();

  // Generamos y hasheamos el PIN como string de 4 dígitos FUERA de la transacción
  const pin = generatePin();
  const pinHash = await hashPin(pin, opts.bcryptCost);
  const draftSessionId = opts.draftSessionId ?? crypto.randomUUID();
  const reservationId = crypto.randomUUID();
  const expiresAt = now + ttlMs;

  return runImmediateTransaction(handle.sqlite, () => {
    if (opts.previousReservationId) {
      handle.sqlite
        .prepare(
          `UPDATE username_reservations
           SET status = 'EXPIRED',
               pin_hash = NULL,
               draft_session_id = NULL,
               released_at = ?
           WHERE id = ? AND status = 'RESERVED'`,
        )
        .run(now, opts.previousReservationId);
    }

    const allocated = allocateUsernameTx(handle.sqlite, chosenWord, now, cooldownMs);

    handle.sqlite
      .prepare(
        `INSERT INTO username_reservations
         (id, username, word, seq_number, pin_hash, draft_session_id, status, expires_at, released_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'RESERVED', ?, NULL, ?)`,
      )
      .run(
        reservationId,
        allocated.username,
        allocated.word,
        allocated.seqNumber,
        pinHash,
        draftSessionId,
        expiresAt,
        now,
      );

    return {
      reservationId,
      username: allocated.username,
      word: allocated.word,
      seqNumber: allocated.seqNumber,
      pin,
      draftSessionId,
      expiresAt,
      recycled: allocated.recycled,
    };
  });
}

export async function swapReservationWord(
  handle: DatabaseHandle,
  opts: {
    currentReservationId?: string;
    currentDraftSessionId?: string;
    requestedWord?: string;
    now?: number;
    ttlMs?: number;
    cooldownMs?: number;
    bcryptCost?: number;
  },
): Promise<ReservationResult> {
  const now = opts.now ?? Date.now();
  const ttlMs = opts.ttlMs ?? getReservationTtlMs();
  const cooldownMs = opts.cooldownMs ?? getRecycleCooldownMs();

  let previousWord: string | undefined;
  let draftSessionId = opts.currentDraftSessionId;

  if (opts.currentReservationId) {
    const existing = handle.sqlite
      .prepare(
        `SELECT word, draft_session_id, status
         FROM username_reservations
         WHERE id = ?`,
      )
      .get(opts.currentReservationId) as
      | { word: string; draft_session_id: string | null; status: string }
      | undefined;

    if (existing) {
      previousWord = existing.word;
      if (!draftSessionId && existing.draft_session_id) {
        draftSessionId = existing.draft_session_id;
      }
    }
  }

  const nextWord: CatalogWord =
    opts.requestedWord &&
    isCatalogWord(opts.requestedWord) &&
    opts.requestedWord !== previousWord
      ? opts.requestedWord
      : pickRandomWord(previousWord);

  return reserveUsername(handle, {
    word: nextWord,
    draftSessionId: draftSessionId ?? crypto.randomUUID(),
    previousReservationId: opts.currentReservationId,
    now,
    ttlMs,
    cooldownMs,
    bcryptCost: opts.bcryptCost,
  });
}

export function consolidateReservation(
  handle: DatabaseHandle,
  opts: {
    reservationId: string;
    draftSessionId?: string;
    board: BoardDraftInput;
    now?: number;
  },
): ConsolidationResult {
  const now = opts.now ?? Date.now();

  return runImmediateTransaction(handle.sqlite, () => {
    expireStaleReservations(handle.sqlite, now);

    const reservation = handle.sqlite
      .prepare(
        `SELECT id, username, word, seq_number, pin_hash, draft_session_id, status, expires_at
         FROM username_reservations
         WHERE id = ?`,
      )
      .get(opts.reservationId) as
      | {
          id: string;
          username: string;
          word: string;
          seq_number: number;
          pin_hash: string | null;
          draft_session_id: string | null;
          status: 'RESERVED' | 'CONFIRMED' | 'EXPIRED';
          expires_at: number;
        }
      | undefined;

    if (!reservation) {
      throw new AuthServiceError(
        'RESERVATION_NOT_FOUND',
        'No se encontró la reserva temporal. Pulsa «Crear usuario» para generar una nueva.',
        404,
      );
    }

    if (reservation.status === 'EXPIRED' || reservation.expires_at <= now) {
      throw new AuthServiceError(
        'RESERVATION_EXPIRED',
        'Tu reserva temporal ha caducado y se ha liberado el usuario. Tu borrador sigue intacto; genera un usuario nuevo para guardar.',
        410,
      );
    }

    if (reservation.status === 'CONFIRMED' || !reservation.pin_hash) {
      throw new AuthServiceError(
        'RESERVATION_ALREADY_CONFIRMED',
        'Esta reserva ya ha sido consolidada.',
        409,
      );
    }

    if (
      opts.draftSessionId &&
      reservation.draft_session_id !== opts.draftSessionId
    ) {
      throw new AuthServiceError(
        'RESERVATION_NOT_FOUND',
        'La sesión de borrador no coincide con la reserva.',
        403,
      );
    }

    const userId = crypto.randomUUID();
    const boardId = crypto.randomUUID();
    const shareSlug = crypto.randomBytes(12).toString('base64url');

    try {
      handle.sqlite
        .prepare(
          `INSERT INTO users (id, username, word, seq_number, pin_hash, failed_attempts, locked_until, created_at)
           VALUES (?, ?, ?, ?, ?, 0, NULL, ?)`,
        )
        .run(
          userId,
          reservation.username,
          reservation.word,
          reservation.seq_number,
          reservation.pin_hash,
          now,
        );
    } catch {
      throw new AuthServiceError(
        'USERNAME_CONFLICT',
        'El nombre de usuario ya está en uso. Genera uno nuevo.',
        409,
      );
    }

    handle.sqlite
      .prepare(
        `INSERT INTO boards
         (id, user_id, title, share_slug, is_public, theme, cols, rows, position, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .run(
        boardId,
        userId,
        opts.board.title,
        shareSlug,
        opts.board.isPublic ? 1 : 0,
        opts.board.theme,
        opts.board.cols,
        opts.board.rows,
        now,
        now,
      );

    const insertTile = handle.sqlite.prepare(
      `INSERT INTO tiles
       (id, board_id, title, url, icon_type, icon_value, color, row_index, col_index, position)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const tile of opts.board.tiles) {
      insertTile.run(
        crypto.randomUUID(),
        boardId,
        tile.title,
        tile.url,
        tile.iconType,
        tile.iconValue,
        tile.color,
        tile.rowIndex,
        tile.colIndex,
        tile.position,
      );
    }

    // Cerramos la reserva limpiando pin_hash y draft_session_id (solo viven en users)
    handle.sqlite
      .prepare(
        `UPDATE username_reservations
         SET status = 'CONFIRMED',
             pin_hash = NULL,
             draft_session_id = NULL,
             released_at = ?
         WHERE id = ?`,
      )
      .run(now, reservation.id);

    return {
      userId,
      username: reservation.username,
      boardId,
      shareSlug,
      isPublic: opts.board.isPublic,
      tileCount: opts.board.tiles.length,
    };
  });
}

export async function loginWithPin(
  handle: DatabaseHandle,
  opts: {
    username: string;
    pin: string;
    now?: number;
  },
): Promise<LoginResult> {
  const now = opts.now ?? Date.now();
  const normalizedUsername = opts.username.trim().toLowerCase();

  const user = handle.sqlite
    .prepare(
      `SELECT id, username, word, seq_number, pin_hash, failed_attempts, locked_until
       FROM users
       WHERE username = ?`,
    )
    .get(normalizedUsername) as
    | {
        id: string;
        username: string;
        word: string;
        seq_number: number;
        pin_hash: string;
        failed_attempts: number;
        locked_until: number | null;
      }
    | undefined;

  if (!user) {
    throw new AuthServiceError(
      'INVALID_CREDENTIALS',
      'Usuario o PIN incorrectos.',
      401,
    );
  }

  if (user.locked_until && user.locked_until > now) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((user.locked_until - now) / 1000),
    );
    throw new AuthServiceError(
      'ACCOUNT_LOCKED',
      `Demasiados intentos fallidos para ${user.username}. Espera ${retryAfterSeconds}s e inténtalo de nuevo.`,
      429,
      retryAfterSeconds,
    );
  }

  const valid = await verifyPin(opts.pin, user.pin_hash);
  if (!valid) {
    const nextFailed = user.failed_attempts + 1;
    const backoffMs = computeLoginBackoffMs(nextFailed);
    const lockedUntil = backoffMs > 0 ? now + backoffMs : null;

    handle.sqlite
      .prepare(
        `UPDATE users
         SET failed_attempts = ?, locked_until = ?
         WHERE id = ?`,
      )
      .run(nextFailed, lockedUntil, user.id);

    if (backoffMs > 0) {
      const retryAfterSeconds = Math.ceil(backoffMs / 1000);
      throw new AuthServiceError(
        'ACCOUNT_LOCKED',
        `Demasiados intentos fallidos para ${user.username}. Espera ${retryAfterSeconds}s e inténtalo de nuevo.`,
        429,
        retryAfterSeconds,
      );
    }

    throw new AuthServiceError(
      'INVALID_CREDENTIALS',
      'Usuario o PIN incorrectos.',
      401,
    );
  }

  if (user.failed_attempts > 0 || user.locked_until !== null) {
    handle.sqlite
      .prepare(
        `UPDATE users
         SET failed_attempts = 0, locked_until = NULL
         WHERE id = ?`,
      )
      .run(user.id);
  }

  return {
    userId: user.id,
    username: user.username,
    word: user.word,
    seqNumber: user.seq_number,
  };
}

export function getAuthStatus(
  handle: DatabaseHandle,
  session: SessionPayload | null,
  now: number = Date.now(),
): AuthStatusResult {
  expireStaleReservations(handle.sqlite, now);

  if (!session) {
    return { state: 'anonymous' };
  }

  if (session.kind === 'reservation') {
    const row = handle.sqlite
      .prepare(
        `SELECT id, username, word, seq_number, expires_at
         FROM username_reservations
         WHERE id = ? AND status = 'RESERVED' AND expires_at > ?`,
      )
      .get(session.sub, now) as
      | {
          id: string;
          username: string;
          word: string;
          seq_number: number;
          expires_at: number;
        }
      | undefined;

    if (!row) return { state: 'anonymous' };

    return {
      state: 'reserved',
      reservationId: row.id,
      username: row.username,
      word: row.word,
      seqNumber: row.seq_number,
      expiresAt: row.expires_at,
    };
  }

  const user = handle.sqlite
    .prepare(
      `SELECT u.id, u.username, u.word, u.seq_number,
              (SELECT COUNT(*) FROM boards b WHERE b.user_id = u.id) AS board_count
       FROM users u
       WHERE u.id = ?`,
    )
    .get(session.sub) as
    | {
        id: string;
        username: string;
        word: string;
        seq_number: number;
        board_count: number;
      }
    | undefined;

  if (!user) return { state: 'anonymous' };

  return {
    state: 'authenticated',
    userId: user.id,
    username: user.username,
    word: user.word,
    seqNumber: user.seq_number,
    boardCount: user.board_count,
  };
}
