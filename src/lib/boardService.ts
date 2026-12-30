import crypto from 'node:crypto';
import {
  execSql,
  queryAll,
  queryOne,
  runImmediateTransaction,
  type DatabaseHandle,
  type SqlExecutor,
} from '@/db';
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
    rowIndex: Number(row.row_index),
    colIndex: Number(row.col_index),
    position: Number(row.position),
  };
}

function mapBoard(row: RawBoardRow, tiles: RawTileRow[]): BoardItem {
  return {
    id: row.id,
    title: row.title,
    shareSlug: row.share_slug,
    isPublic: Number(row.is_public) === 1,
    theme: row.theme,
    cols: Number(row.cols),
    rows: Number(row.rows),
    position: Number(row.position),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    tiles: tiles.map(mapTile),
  };
}

function generateShareSlug(): string {
  return crypto.randomBytes(12).toString('base64url');
}

async function getOwnedBoardRow(
  executor: SqlExecutor,
  userId: string,
  boardId: string,
): Promise<RawBoardRow> {
  const row = await queryOne<RawBoardRow>(
    executor,
    'SELECT * FROM boards WHERE id = ? AND user_id = ?',
    [boardId, userId],
  );

  if (!row) {
    throw new BoardServiceError(
      'BOARD_NOT_FOUND',
      'No se encontró el tablero.',
      404,
    );
  }
  return row;
}

async function getBoardTilesRows(
  executor: SqlExecutor,
  boardId: string,
): Promise<RawTileRow[]> {
  return queryAll<RawTileRow>(
    executor,
    `SELECT * FROM tiles
     WHERE board_id = ?
     ORDER BY row_index ASC, col_index ASC, position ASC`,
    [boardId],
  );
}

async function listUserBoardsWithExecutor(
  executor: SqlExecutor,
  userId: string,
): Promise<BoardItem[]> {
  const boardRows = await queryAll<RawBoardRow>(
    executor,
    `SELECT * FROM boards
     WHERE user_id = ?
     ORDER BY position ASC, created_at ASC`,
    [userId],
  );

  if (boardRows.length === 0) return [];

  // Cargamos todos los tiles del usuario en una sola consulta para minimizar viajes HTTP a Turso
  const allTiles = await queryAll<RawTileRow>(
    executor,
    `SELECT t.* FROM tiles t
     JOIN boards b ON b.id = t.board_id
     WHERE b.user_id = ?
     ORDER BY t.row_index ASC, t.col_index ASC, t.position ASC`,
    [userId],
  );

  const tilesByBoard = new Map<string, RawTileRow[]>();
  for (const tile of allTiles) {
    const bucket = tilesByBoard.get(tile.board_id);
    if (bucket) {
      bucket.push(tile);
    } else {
      tilesByBoard.set(tile.board_id, [tile]);
    }
  }

  return boardRows.map((row) => mapBoard(row, tilesByBoard.get(row.id) ?? []));
}

export async function listUserBoards(
  handle: DatabaseHandle,
  userId: string,
): Promise<BoardItem[]> {
  return listUserBoardsWithExecutor(handle.client, userId);
}

export async function getUserBoard(
  handle: DatabaseHandle,
  userId: string,
  boardId: string,
): Promise<BoardItem> {
  const row = await getOwnedBoardRow(handle.client, userId, boardId);
  const tiles = await getBoardTilesRows(handle.client, row.id);
  return mapBoard(row, tiles);
}

export async function createBoard(
  handle: DatabaseHandle,
  userId: string,
  input: {
    title: string;
    theme?: string;
    cols?: number;
    rows?: number;
    isPublic?: boolean;
  },
): Promise<BoardItem> {
  const now = Date.now();
  const id = crypto.randomUUID();
  const shareSlug = generateShareSlug();

  return runImmediateTransaction(handle.client, async (tx) => {
    const maxPos = await queryOne<{ max_pos: number }>(
      tx,
      'SELECT COALESCE(MAX(position), -1) AS max_pos FROM boards WHERE user_id = ?',
      [userId],
    );

    const position = Number(maxPos?.max_pos ?? -1) + 1;
    const theme = input.theme ?? 'ocean';
    const cols = input.cols ?? 7;
    const rows = input.rows ?? 5;
    const isPublic = input.isPublic ? 1 : 0;

    await execSql(
      tx,
      `INSERT INTO boards
       (id, user_id, title, share_slug, is_public, theme, cols, rows, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, userId, input.title, shareSlug, isPublic, theme, cols, rows, position, now, now],
    );

    const created = await getOwnedBoardRow(tx, userId, id);
    return mapBoard(created, []);
  });
}

/**
 * Guarda un borrador local en la cuenta del usuario como primer tablero (position = 0),
 * desplazando en +1 la posición de los tableros que ya tuviera guardados.
 */
export async function importDraftBoardAsFirst(
  handle: DatabaseHandle,
  userId: string,
  draft: BoardDraftInput,
): Promise<BoardItem> {
  const now = Date.now();
  const boardId = crypto.randomUUID();
  const shareSlug = generateShareSlug();

  return runImmediateTransaction(handle.client, async (tx) => {
    await execSql(
      tx,
      'UPDATE boards SET position = position + 1 WHERE user_id = ?',
      [userId],
    );

    await execSql(
      tx,
      `INSERT INTO boards
       (id, user_id, title, share_slug, is_public, theme, cols, rows, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      [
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
      ],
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

      await execSql(
        tx,
        `INSERT INTO tiles
         (id, board_id, title, url, icon_type, icon_value, color, row_index, col_index, position)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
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
        ],
      );
    }

    const created = await getOwnedBoardRow(tx, userId, boardId);
    const tiles = await getBoardTilesRows(tx, boardId);
    return mapBoard(created, tiles);
  });
}

export async function updateBoard(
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
): Promise<BoardItem> {
  const now = Date.now();

  return runImmediateTransaction(handle.client, async (tx) => {
    const current = await getOwnedBoardRow(tx, userId, boardId);
    const currentCols = Number(current.cols);
    const currentRows = Number(current.rows);

    const nextTitle = patch.title ?? current.title;
    const nextTheme = patch.theme ?? current.theme;
    const nextCols = patch.cols ?? currentCols;
    const nextRows = patch.rows ?? currentRows;
    const nextIsPublic =
      typeof patch.isPublic === 'boolean'
        ? patch.isPublic
          ? 1
          : 0
        : Number(current.is_public);

    if (nextCols < currentCols || nextRows < currentRows) {
      const bounds = await queryOne<{ max_col: number; max_row: number }>(
        tx,
        `SELECT COALESCE(MAX(col_index), -1) AS max_col,
                COALESCE(MAX(row_index), -1) AS max_row
         FROM tiles
         WHERE board_id = ?`,
        [boardId],
      );

      const minCols = Math.max(1, Number(bounds?.max_col ?? -1) + 1);
      const minRows = Math.max(1, Number(bounds?.max_row ?? -1) + 1);
      if (nextCols < minCols || nextRows < minRows) {
        throw new BoardServiceError(
          'GRID_TOO_SMALL',
          `No puedes reducir la cuadrícula por debajo de ${minCols}×${minRows} porque hay enlaces ocupando esas celdas.`,
          409,
        );
      }
    }

    await execSql(
      tx,
      `UPDATE boards
       SET title = ?, theme = ?, cols = ?, rows = ?, is_public = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [nextTitle, nextTheme, nextCols, nextRows, nextIsPublic, now, boardId, userId],
    );

    const updated = await getOwnedBoardRow(tx, userId, boardId);
    const tiles = await getBoardTilesRows(tx, boardId);
    return mapBoard(updated, tiles);
  });
}

export async function deleteBoard(
  handle: DatabaseHandle,
  userId: string,
  boardId: string,
): Promise<void> {
  const result = await execSql(
    handle.client,
    'DELETE FROM boards WHERE id = ? AND user_id = ?',
    [boardId, userId],
  );

  if (result.rowsAffected === 0) {
    throw new BoardServiceError(
      'BOARD_NOT_FOUND',
      'No se encontró el tablero.',
      404,
    );
  }
}

export async function reorderBoards(
  handle: DatabaseHandle,
  userId: string,
  orderedIds: string[],
): Promise<BoardItem[]> {
  const now = Date.now();

  return runImmediateTransaction(handle.client, async (tx) => {
    const owned = await queryAll<{ id: string }>(
      tx,
      'SELECT id FROM boards WHERE user_id = ? ORDER BY position ASC',
      [userId],
    );
    const ownedSet = new Set(owned.map((b) => b.id));

    let pos = 0;
    const applied = new Set<string>();
    for (const id of orderedIds) {
      if (ownedSet.has(id) && !applied.has(id)) {
        await execSql(
          tx,
          'UPDATE boards SET position = ?, updated_at = ? WHERE id = ? AND user_id = ?',
          [pos, now, id, userId],
        );
        applied.add(id);
        pos += 1;
      }
    }
    for (const row of owned) {
      if (!applied.has(row.id)) {
        await execSql(
          tx,
          'UPDATE boards SET position = ?, updated_at = ? WHERE id = ? AND user_id = ?',
          [pos, now, row.id, userId],
        );
        pos += 1;
      }
    }

    return listUserBoardsWithExecutor(tx, userId);
  });
}

export async function duplicateBoard(
  handle: DatabaseHandle,
  userId: string,
  boardId: string,
): Promise<BoardItem> {
  const now = Date.now();

  return runImmediateTransaction(handle.client, async (tx) => {
    const source = await getOwnedBoardRow(tx, userId, boardId);
    const sourceTiles = await getBoardTilesRows(tx, boardId);
    const maxPos = await queryOne<{ max_pos: number }>(
      tx,
      'SELECT COALESCE(MAX(position), -1) AS max_pos FROM boards WHERE user_id = ?',
      [userId],
    );

    const newBoardId = crypto.randomUUID();
    const newTitle = `${source.title} (copia)`.slice(0, 80);
    const newSlug = generateShareSlug();

    await execSql(
      tx,
      `INSERT INTO boards
       (id, user_id, title, share_slug, is_public, theme, cols, rows, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
      [
        newBoardId,
        userId,
        newTitle,
        newSlug,
        source.theme,
        Number(source.cols),
        Number(source.rows),
        Number(maxPos?.max_pos ?? -1) + 1,
        now,
        now,
      ],
    );

    for (const tile of sourceTiles) {
      await execSql(
        tx,
        `INSERT INTO tiles
         (id, board_id, title, url, icon_type, icon_value, color, row_index, col_index, position)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(),
          newBoardId,
          tile.title,
          tile.url,
          tile.icon_type,
          tile.icon_value,
          tile.color,
          Number(tile.row_index),
          Number(tile.col_index),
          Number(tile.position),
        ],
      );
    }

    const created = await getOwnedBoardRow(tx, userId, newBoardId);
    const tiles = await getBoardTilesRows(tx, newBoardId);
    return mapBoard(created, tiles);
  });
}

export async function updateBoardShare(
  handle: DatabaseHandle,
  userId: string,
  boardId: string,
  input: {
    isPublic?: boolean;
    regenerateSlug?: boolean;
  },
): Promise<BoardItem> {
  const now = Date.now();

  return runImmediateTransaction(handle.client, async (tx) => {
    const current = await getOwnedBoardRow(tx, userId, boardId);
    const nextIsPublic =
      typeof input.isPublic === 'boolean'
        ? input.isPublic
          ? 1
          : 0
        : Number(current.is_public);
    const nextSlug = input.regenerateSlug
      ? generateShareSlug()
      : current.share_slug;

    await execSql(
      tx,
      `UPDATE boards
       SET is_public = ?, share_slug = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [nextIsPublic, nextSlug, now, boardId, userId],
    );

    const updated = await getOwnedBoardRow(tx, userId, boardId);
    const tiles = await getBoardTilesRows(tx, boardId);
    return mapBoard(updated, tiles);
  });
}

export async function addTile(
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
): Promise<TileItem> {
  const now = Date.now();

  return runImmediateTransaction(handle.client, async (tx) => {
    const board = await getOwnedBoardRow(tx, userId, boardId);
    const boardCols = Number(board.cols);
    const boardRows = Number(board.rows);

    if (
      input.rowIndex < 0 ||
      input.rowIndex >= boardRows ||
      input.colIndex < 0 ||
      input.colIndex >= boardCols
    ) {
      throw new BoardServiceError(
        'CELL_OUT_OF_BOUNDS',
        'La posición está fuera de la cuadrícula del tablero.',
        400,
      );
    }

    const occupied = await queryOne<{ id: string }>(
      tx,
      'SELECT id FROM tiles WHERE board_id = ? AND row_index = ? AND col_index = ?',
      [boardId, input.rowIndex, input.colIndex],
    );

    if (occupied) {
      throw new BoardServiceError(
        'CELL_OCCUPIED',
        'Esa celda ya contiene un enlace.',
        409,
      );
    }

    const id = crypto.randomUUID();
    const position = input.rowIndex * boardCols + input.colIndex;

    await execSql(
      tx,
      `INSERT INTO tiles
       (id, board_id, title, url, icon_type, icon_value, color, row_index, col_index, position)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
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
      ],
    );

    await execSql(tx, 'UPDATE boards SET updated_at = ? WHERE id = ?', [
      now,
      boardId,
    ]);

    const row = await queryOne<RawTileRow>(
      tx,
      'SELECT * FROM tiles WHERE id = ?',
      [id],
    );
    return mapTile(row!);
  });
}

export async function updateTile(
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
): Promise<TileItem> {
  const now = Date.now();

  return runImmediateTransaction(handle.client, async (tx) => {
    await getOwnedBoardRow(tx, userId, boardId);

    const current = await queryOne<RawTileRow>(
      tx,
      'SELECT * FROM tiles WHERE id = ? AND board_id = ?',
      [tileId, boardId],
    );

    if (!current) {
      throw new BoardServiceError(
        'TILE_NOT_FOUND',
        'No se encontró el enlace.',
        404,
      );
    }

    await execSql(
      tx,
      `UPDATE tiles
       SET title = ?, url = ?, icon_type = ?, icon_value = ?, color = ?
       WHERE id = ? AND board_id = ?`,
      [
        patch.title ?? current.title,
        patch.url ?? current.url,
        patch.iconType ?? current.icon_type,
        patch.iconValue ?? current.icon_value,
        patch.color ?? current.color,
        tileId,
        boardId,
      ],
    );

    await execSql(tx, 'UPDATE boards SET updated_at = ? WHERE id = ?', [
      now,
      boardId,
    ]);

    const updated = await queryOne<RawTileRow>(
      tx,
      'SELECT * FROM tiles WHERE id = ?',
      [tileId],
    );
    return mapTile(updated!);
  });
}

export async function deleteTile(
  handle: DatabaseHandle,
  userId: string,
  boardId: string,
  tileId: string,
): Promise<void> {
  const now = Date.now();

  await runImmediateTransaction(handle.client, async (tx) => {
    await getOwnedBoardRow(tx, userId, boardId);
    const result = await execSql(
      tx,
      'DELETE FROM tiles WHERE id = ? AND board_id = ?',
      [tileId, boardId],
    );

    if (result.rowsAffected === 0) {
      throw new BoardServiceError(
        'TILE_NOT_FOUND',
        'No se encontró el enlace.',
        404,
      );
    }

    await execSql(tx, 'UPDATE boards SET updated_at = ? WHERE id = ?', [
      now,
      boardId,
    ]);
  });
}

/**
 * Mueve un tile a una celda vacía o intercambia posiciones si la celda destino
 * ya está ocupada (drag & drop atómico).
 */
export async function moveOrSwapTile(
  handle: DatabaseHandle,
  userId: string,
  boardId: string,
  input: {
    tileId: string;
    targetRow: number;
    targetCol: number;
  },
): Promise<BoardItem> {
  const now = Date.now();

  return runImmediateTransaction(handle.client, async (tx) => {
    const board = await getOwnedBoardRow(tx, userId, boardId);
    const boardCols = Number(board.cols);
    const boardRows = Number(board.rows);

    if (
      input.targetRow < 0 ||
      input.targetRow >= boardRows ||
      input.targetCol < 0 ||
      input.targetCol >= boardCols
    ) {
      throw new BoardServiceError(
        'CELL_OUT_OF_BOUNDS',
        'La celda destino está fuera de la cuadrícula.',
        400,
      );
    }

    const source = await queryOne<RawTileRow>(
      tx,
      'SELECT * FROM tiles WHERE id = ? AND board_id = ?',
      [input.tileId, boardId],
    );

    if (!source) {
      throw new BoardServiceError(
        'TILE_NOT_FOUND',
        'No se encontró el enlace que intentas mover.',
        404,
      );
    }

    const srcRow = Number(source.row_index);
    const srcCol = Number(source.col_index);

    if (srcRow === input.targetRow && srcCol === input.targetCol) {
      const tiles = await getBoardTilesRows(tx, boardId);
      return mapBoard(board, tiles);
    }

    const target = await queryOne<RawTileRow>(
      tx,
      'SELECT * FROM tiles WHERE board_id = ? AND row_index = ? AND col_index = ?',
      [boardId, input.targetRow, input.targetCol],
    );

    if (target) {
      await execSql(
        tx,
        'UPDATE tiles SET row_index = ?, col_index = ?, position = ? WHERE id = ? AND board_id = ?',
        [srcRow, srcCol, srcRow * boardCols + srcCol, target.id, boardId],
      );
    }

    await execSql(
      tx,
      'UPDATE tiles SET row_index = ?, col_index = ?, position = ? WHERE id = ? AND board_id = ?',
      [
        input.targetRow,
        input.targetCol,
        input.targetRow * boardCols + input.targetCol,
        source.id,
        boardId,
      ],
    );

    await execSql(tx, 'UPDATE boards SET updated_at = ? WHERE id = ?', [
      now,
      boardId,
    ]);

    const updated = await getOwnedBoardRow(tx, userId, boardId);
    const tiles = await getBoardTilesRows(tx, boardId);
    return mapBoard(updated, tiles);
  });
}

/**
 * Carga un tablero público por share_slug en modo solo lectura.
 * Devuelve null si no existe o si is_public = 0 (nunca expone tableros privados).
 */
export async function getPublicBoardBySlug(
  handle: DatabaseHandle,
  shareSlug: string,
): Promise<(BoardItem & { ownerUsername: string }) | null> {
  const row = await queryOne<RawBoardRow & { owner_username: string }>(
    handle.client,
    `SELECT b.*, u.username AS owner_username
     FROM boards b
     JOIN users u ON u.id = b.user_id
     WHERE b.share_slug = ? AND b.is_public = 1`,
    [shareSlug],
  );

  if (!row) return null;

  const tiles = await getBoardTilesRows(handle.client, row.id);
  return {
    ...mapBoard(row, tiles),
    ownerUsername: row.owner_username,
  };
}
