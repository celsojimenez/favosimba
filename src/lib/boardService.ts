import crypto from 'node:crypto';
import { runImmediateTransaction, type DatabaseHandle } from '@/db';
import type { BoardDraftInput } from './authService';
import type { BoardItem, TileItem } from './boardShared';

export type BoardErrorCode =
  | 'BOARD_NOT_FOUND'
  | 'TILE_NOT_FOUND'
  | 'CELL_OUT_OF_BOUNDS'
  | 'CELL_OCCUPIED'
  | 'GRID_TOO_SMALL'
  | 'VALIDATION_ERROR';

export class BoardServiceError extends Error {
  constructor(
    public readonly code: BoardErrorCode,
    message: string,
    public readonly httpStatus: number,
  ) {
    super(message);
    this.name = 'BoardServiceError';
  }
}

interface RawBoardRow {
  id: string;
  user_id: string;
  title: string;
  share_slug: string;
  is_public: number;
  theme: string;
  cols: number;
  rows: number;
  position: number;
  created_at: number;
  updated_at: number;
}

interface RawTileRow {
  id: string;
  board_id: string;
  title: string;
  url: string;
  icon_type: 'favicon' | 'emoji' | 'letter' | 'url';
  icon_value: string;
  color: string;
  row_index: number;
  col_index: number;
  position: number;
}

function mapTile(row: RawTileRow): TileItem {
  return {
    id: row.id,
    boardId: row.board_id,
    title: row.title,
    url: row.url,
    iconType: row.icon_type,
    iconValue: row.icon_value,
    color: row.color,
    rowIndex: row.row_index,
    colIndex: row.col_index,
    position: row.position,
  };
}

function mapBoard(row: RawBoardRow, tiles: RawTileRow[]): BoardItem {
  return {
    id: row.id,
    title: row.title,
    shareSlug: row.share_slug,
    isPublic: row.is_public === 1,
    theme: row.theme,
    cols: row.cols,
    rows: row.rows,
    position: row.position,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    tiles: tiles.map(mapTile),
  };
}

function generateShareSlug(): string {
  return crypto.randomBytes(12).toString('base64url');
}

function getOwnedBoardRow(
  handle: DatabaseHandle,
  userId: string,
  boardId: string,
): RawBoardRow {
  const row = handle.sqlite
    .prepare('SELECT * FROM boards WHERE id = ? AND user_id = ?')
    .get(boardId, userId) as RawBoardRow | undefined;

  if (!row) {
    throw new BoardServiceError(
      'BOARD_NOT_FOUND',
      'No se encontró el tablero.',
      404,
    );
  }
  return row;
}

function getBoardTilesRows(
  handle: DatabaseHandle,
  boardId: string,
): RawTileRow[] {
  return handle.sqlite
    .prepare(
      `SELECT * FROM tiles
       WHERE board_id = ?
       ORDER BY row_index ASC, col_index ASC, position ASC`,
    )
    .all(boardId) as RawTileRow[];
}

export function listUserBoards(
  handle: DatabaseHandle,
  userId: string,
): BoardItem[] {
  const boardRows = handle.sqlite
    .prepare(
      `SELECT * FROM boards
       WHERE user_id = ?
       ORDER BY position ASC, created_at ASC`,
    )
    .all(userId) as RawBoardRow[];

  if (boardRows.length === 0) return [];

  const getTiles = handle.sqlite.prepare(
    `SELECT * FROM tiles
     WHERE board_id = ?
     ORDER BY row_index ASC, col_index ASC, position ASC`,
  );

  return boardRows.map((row) => {
    const tiles = getTiles.all(row.id) as RawTileRow[];
    return mapBoard(row, tiles);
  });
}

export function getUserBoard(
  handle: DatabaseHandle,
  userId: string,
  boardId: string,
): BoardItem {
  const row = getOwnedBoardRow(handle, userId, boardId);
  const tiles = getBoardTilesRows(handle, row.id);
  return mapBoard(row, tiles);
}

export function createBoard(
  handle: DatabaseHandle,
  userId: string,
  input: {
    title: string;
    theme?: string;
    cols?: number;
    rows?: number;
    isPublic?: boolean;
  },
): BoardItem {
  const now = Date.now();
  const id = crypto.randomUUID();
  const shareSlug = generateShareSlug();

  return runImmediateTransaction(handle.sqlite, () => {
    const maxPos = handle.sqlite
      .prepare(
        'SELECT COALESCE(MAX(position), -1) AS max_pos FROM boards WHERE user_id = ?',
      )
      .get(userId) as { max_pos: number };

    const position = maxPos.max_pos + 1;
    const theme = input.theme ?? 'ocean';
    const cols = input.cols ?? 7;
    const rows = input.rows ?? 5;
    const isPublic = input.isPublic ? 1 : 0;

    handle.sqlite
      .prepare(
        `INSERT INTO boards
         (id, user_id, title, share_slug, is_public, theme, cols, rows, position, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, userId, input.title, shareSlug, isPublic, theme, cols, rows, position, now, now);

    const created = getOwnedBoardRow(handle, userId, id);
    return mapBoard(created, []);
  });
}

/**
 * Guarda un borrador local en la cuenta del usuario como primer tablero (position = 0),
 * desplazando en +1 la posición de los tableros que ya tuviera guardados.
 */
export function importDraftBoardAsFirst(
  handle: DatabaseHandle,
  userId: string,
  draft: BoardDraftInput,
): BoardItem {
  const now = Date.now();
  const boardId = crypto.randomUUID();
  const shareSlug = generateShareSlug();

  return runImmediateTransaction(handle.sqlite, () => {
    handle.sqlite
      .prepare('UPDATE boards SET position = position + 1 WHERE user_id = ?')
      .run(userId);

    handle.sqlite
      .prepare(
        `INSERT INTO boards
         (id, user_id, title, share_slug, is_public, theme, cols, rows, position, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .run(
        boardId,
        userId,
        draft.title,
        shareSlug,
        draft.isPublic ? 1 : 0,
        draft.theme,
        draft.cols,
        draft.rows,
        now,
        now,
      );

    const insertTile = handle.sqlite.prepare(
      `INSERT INTO tiles
       (id, board_id, title, url, icon_type, icon_value, color, row_index, col_index, position)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    const occupied = new Set<string>();
    for (const tile of draft.tiles) {
      if (
        tile.rowIndex < 0 ||
        tile.rowIndex >= draft.rows ||
        tile.colIndex < 0 ||
        tile.colIndex >= draft.cols
      ) {
        continue;
      }
      const key = `${tile.rowIndex}:${tile.colIndex}`;
      if (occupied.has(key)) continue;
      occupied.add(key);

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
        tile.rowIndex * draft.cols + tile.colIndex,
      );
    }

    return getUserBoard(handle, userId, boardId);
  });
}

export function updateBoard(
  handle: DatabaseHandle,
  userId: string,
  boardId: string,
  patch: {
    title?: string;
    theme?: string;
    cols?: number;
    rows?: number;
    isPublic?: boolean;
  },
): BoardItem {
  const now = Date.now();

  return runImmediateTransaction(handle.sqlite, () => {
    const current = getOwnedBoardRow(handle, userId, boardId);

    const nextTitle = patch.title ?? current.title;
    const nextTheme = patch.theme ?? current.theme;
    const nextCols = patch.cols ?? current.cols;
    const nextRows = patch.rows ?? current.rows;
    const nextIsPublic =
      typeof patch.isPublic === 'boolean'
        ? patch.isPublic
          ? 1
          : 0
        : current.is_public;

    if (nextCols < current.cols || nextRows < current.rows) {
      const bounds = handle.sqlite
        .prepare(
          `SELECT COALESCE(MAX(col_index), -1) AS max_col,
                  COALESCE(MAX(row_index), -1) AS max_row
           FROM tiles
           WHERE board_id = ?`,
        )
        .get(boardId) as { max_col: number; max_row: number };

      const minCols = Math.max(1, bounds.max_col + 1);
      const minRows = Math.max(1, bounds.max_row + 1);
      if (nextCols < minCols || nextRows < minRows) {
        throw new BoardServiceError(
          'GRID_TOO_SMALL',
          `No puedes reducir la cuadrícula por debajo de ${minCols}×${minRows} porque hay enlaces ocupando esas celdas.`,
          409,
        );
      }
    }

    handle.sqlite
      .prepare(
        `UPDATE boards
         SET title = ?, theme = ?, cols = ?, rows = ?, is_public = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(nextTitle, nextTheme, nextCols, nextRows, nextIsPublic, now, boardId, userId);

    const updated = getOwnedBoardRow(handle, userId, boardId);
    const tiles = getBoardTilesRows(handle, boardId);
    return mapBoard(updated, tiles);
  });
}

export function deleteBoard(
  handle: DatabaseHandle,
  userId: string,
  boardId: string,
): void {
  const result = handle.sqlite
    .prepare('DELETE FROM boards WHERE id = ? AND user_id = ?')
    .run(boardId, userId);

  if (result.changes === 0) {
    throw new BoardServiceError(
      'BOARD_NOT_FOUND',
      'No se encontró el tablero.',
      404,
    );
  }
}

export function reorderBoards(
  handle: DatabaseHandle,
  userId: string,
  orderedIds: string[],
): BoardItem[] {
  const now = Date.now();

  return runImmediateTransaction(handle.sqlite, () => {
    const owned = handle.sqlite
      .prepare('SELECT id FROM boards WHERE user_id = ? ORDER BY position ASC')
      .all(userId) as Array<{ id: string }>;
    const ownedSet = new Set(owned.map((b) => b.id));

    const updatePos = handle.sqlite.prepare(
      'UPDATE boards SET position = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    );

    let pos = 0;
    const applied = new Set<string>();
    for (const id of orderedIds) {
      if (ownedSet.has(id) && !applied.has(id)) {
        updatePos.run(pos, now, id, userId);
        applied.add(id);
        pos += 1;
      }
    }
    for (const row of owned) {
      if (!applied.has(row.id)) {
        updatePos.run(pos, now, row.id, userId);
        pos += 1;
      }
    }

    return listUserBoards(handle, userId);
  });
}

export function duplicateBoard(
  handle: DatabaseHandle,
  userId: string,
  boardId: string,
): BoardItem {
  const now = Date.now();

  return runImmediateTransaction(handle.sqlite, () => {
    const source = getOwnedBoardRow(handle, userId, boardId);
    const sourceTiles = getBoardTilesRows(handle, boardId);
    const maxPos = handle.sqlite
      .prepare(
        'SELECT COALESCE(MAX(position), -1) AS max_pos FROM boards WHERE user_id = ?',
      )
      .get(userId) as { max_pos: number };

    const newBoardId = crypto.randomUUID();
    const newTitle = `${source.title} (copia)`.slice(0, 80);
    const newSlug = generateShareSlug();

    handle.sqlite
      .prepare(
        `INSERT INTO boards
         (id, user_id, title, share_slug, is_public, theme, cols, rows, position, created_at, updated_at)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        newBoardId,
        userId,
        newTitle,
        newSlug,
        source.theme,
        source.cols,
        source.rows,
        maxPos.max_pos + 1,
        now,
        now,
      );

    const insertTile = handle.sqlite.prepare(
      `INSERT INTO tiles
       (id, board_id, title, url, icon_type, icon_value, color, row_index, col_index, position)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const tile of sourceTiles) {
      insertTile.run(
        crypto.randomUUID(),
        newBoardId,
        tile.title,
        tile.url,
        tile.icon_type,
        tile.icon_value,
        tile.color,
        tile.row_index,
        tile.col_index,
        tile.position,
      );
    }

    return getUserBoard(handle, userId, newBoardId);
  });
}

export function updateBoardShare(
  handle: DatabaseHandle,
  userId: string,
  boardId: string,
  input: {
    isPublic?: boolean;
    regenerateSlug?: boolean;
  },
): BoardItem {
  const now = Date.now();

  return runImmediateTransaction(handle.sqlite, () => {
    const current = getOwnedBoardRow(handle, userId, boardId);
    const nextIsPublic =
      typeof input.isPublic === 'boolean'
        ? input.isPublic
          ? 1
          : 0
        : current.is_public;
    const nextSlug = input.regenerateSlug
      ? generateShareSlug()
      : current.share_slug;

    handle.sqlite
      .prepare(
        `UPDATE boards
         SET is_public = ?, share_slug = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(nextIsPublic, nextSlug, now, boardId, userId);

    return getUserBoard(handle, userId, boardId);
  });
}

export function addTile(
  handle: DatabaseHandle,
  userId: string,
  boardId: string,
  input: {
    title: string;
    url: string;
    iconType: 'favicon' | 'emoji' | 'letter' | 'url';
    iconValue: string;
    color: string;
    rowIndex: number;
    colIndex: number;
  },
): TileItem {
  const now = Date.now();

  return runImmediateTransaction(handle.sqlite, () => {
    const board = getOwnedBoardRow(handle, userId, boardId);

    if (
      input.rowIndex < 0 ||
      input.rowIndex >= board.rows ||
      input.colIndex < 0 ||
      input.colIndex >= board.cols
    ) {
      throw new BoardServiceError(
        'CELL_OUT_OF_BOUNDS',
        'La posición está fuera de la cuadrícula del tablero.',
        400,
      );
    }

    const occupied = handle.sqlite
      .prepare(
        'SELECT id FROM tiles WHERE board_id = ? AND row_index = ? AND col_index = ?',
      )
      .get(boardId, input.rowIndex, input.colIndex) as { id: string } | undefined;

    if (occupied) {
      throw new BoardServiceError(
        'CELL_OCCUPIED',
        'Esa celda ya contiene un enlace.',
        409,
      );
    }

    const id = crypto.randomUUID();
    const position = input.rowIndex * board.cols + input.colIndex;

    handle.sqlite
      .prepare(
        `INSERT INTO tiles
         (id, board_id, title, url, icon_type, icon_value, color, row_index, col_index, position)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        boardId,
        input.title,
        input.url,
        input.iconType,
        input.iconValue,
        input.color,
        input.rowIndex,
        input.colIndex,
        position,
      );

    handle.sqlite
      .prepare('UPDATE boards SET updated_at = ? WHERE id = ?')
      .run(now, boardId);

    const row = handle.sqlite
      .prepare('SELECT * FROM tiles WHERE id = ?')
      .get(id) as RawTileRow;
    return mapTile(row);
  });
}

export function updateTile(
  handle: DatabaseHandle,
  userId: string,
  boardId: string,
  tileId: string,
  patch: {
    title?: string;
    url?: string;
    iconType?: 'favicon' | 'emoji' | 'letter' | 'url';
    iconValue?: string;
    color?: string;
  },
): TileItem {
  const now = Date.now();

  return runImmediateTransaction(handle.sqlite, () => {
    getOwnedBoardRow(handle, userId, boardId);

    const current = handle.sqlite
      .prepare('SELECT * FROM tiles WHERE id = ? AND board_id = ?')
      .get(tileId, boardId) as RawTileRow | undefined;

    if (!current) {
      throw new BoardServiceError(
        'TILE_NOT_FOUND',
        'No se encontró el enlace.',
        404,
      );
    }

    handle.sqlite
      .prepare(
        `UPDATE tiles
         SET title = ?, url = ?, icon_type = ?, icon_value = ?, color = ?
         WHERE id = ? AND board_id = ?`,
      )
      .run(
        patch.title ?? current.title,
        patch.url ?? current.url,
        patch.iconType ?? current.icon_type,
        patch.iconValue ?? current.icon_value,
        patch.color ?? current.color,
        tileId,
        boardId,
      );

    handle.sqlite
      .prepare('UPDATE boards SET updated_at = ? WHERE id = ?')
      .run(now, boardId);

    const updated = handle.sqlite
      .prepare('SELECT * FROM tiles WHERE id = ?')
      .get(tileId) as RawTileRow;
    return mapTile(updated);
  });
}

export function deleteTile(
  handle: DatabaseHandle,
  userId: string,
  boardId: string,
  tileId: string,
): void {
  const now = Date.now();

  runImmediateTransaction(handle.sqlite, () => {
    getOwnedBoardRow(handle, userId, boardId);
    const result = handle.sqlite
      .prepare('DELETE FROM tiles WHERE id = ? AND board_id = ?')
      .run(tileId, boardId);

    if (result.changes === 0) {
      throw new BoardServiceError(
        'TILE_NOT_FOUND',
        'No se encontró el enlace.',
        404,
      );
    }

    handle.sqlite
      .prepare('UPDATE boards SET updated_at = ? WHERE id = ?')
      .run(now, boardId);
  });
}

/**
 * Mueve un tile a una celda vacía o intercambia posiciones si la celda destino
 * ya está ocupada (drag & drop atómico).
 */
export function moveOrSwapTile(
  handle: DatabaseHandle,
  userId: string,
  boardId: string,
  input: {
    tileId: string;
    targetRow: number;
    targetCol: number;
  },
): BoardItem {
  const now = Date.now();

  return runImmediateTransaction(handle.sqlite, () => {
    const board = getOwnedBoardRow(handle, userId, boardId);

    if (
      input.targetRow < 0 ||
      input.targetRow >= board.rows ||
      input.targetCol < 0 ||
      input.targetCol >= board.cols
    ) {
      throw new BoardServiceError(
        'CELL_OUT_OF_BOUNDS',
        'La celda destino está fuera de la cuadrícula.',
        400,
      );
    }

    const source = handle.sqlite
      .prepare('SELECT * FROM tiles WHERE id = ? AND board_id = ?')
      .get(input.tileId, boardId) as RawTileRow | undefined;

    if (!source) {
      throw new BoardServiceError(
        'TILE_NOT_FOUND',
        'No se encontró el enlace que intentas mover.',
        404,
      );
    }

    if (
      source.row_index === input.targetRow &&
      source.col_index === input.targetCol
    ) {
      return getUserBoard(handle, userId, boardId);
    }

    const target = handle.sqlite
      .prepare(
        'SELECT * FROM tiles WHERE board_id = ? AND row_index = ? AND col_index = ?',
      )
      .get(boardId, input.targetRow, input.targetCol) as RawTileRow | undefined;

    const updatePos = handle.sqlite.prepare(
      'UPDATE tiles SET row_index = ?, col_index = ?, position = ? WHERE id = ? AND board_id = ?',
    );

    if (target) {
      updatePos.run(
        source.row_index,
        source.col_index,
        source.row_index * board.cols + source.col_index,
        target.id,
        boardId,
      );
    }

    updatePos.run(
      input.targetRow,
      input.targetCol,
      input.targetRow * board.cols + input.targetCol,
      source.id,
      boardId,
    );

    handle.sqlite
      .prepare('UPDATE boards SET updated_at = ? WHERE id = ?')
      .run(now, boardId);

    return getUserBoard(handle, userId, boardId);
  });
}

/**
 * Carga un tablero público por share_slug en modo solo lectura.
 * Devuelve null si no existe o si is_public = 0 (nunca expone tableros privados).
 */
export function getPublicBoardBySlug(
  handle: DatabaseHandle,
  shareSlug: string,
): (BoardItem & { ownerUsername: string }) | null {
  const row = handle.sqlite
    .prepare(
      `SELECT b.*, u.username AS owner_username
       FROM boards b
       JOIN users u ON u.id = b.user_id
       WHERE b.share_slug = ? AND b.is_public = 1`,
    )
    .get(shareSlug) as (RawBoardRow & { owner_username: string }) | undefined;

  if (!row) return null;

  const tiles = getBoardTilesRows(handle, row.id);
  return {
    ...mapBoard(row, tiles),
    ownerUsername: row.owner_username,
  };
}
