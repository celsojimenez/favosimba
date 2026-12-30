import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDatabaseHandle, type DatabaseHandle } from '@/db';
import {
  consolidateReservation,
  reserveUsername,
} from '@/lib/authService';
import {
  BoardServiceError,
  addTile,
  createBoard,
  deleteBoard,
  duplicateBoard,
  getPublicBoardBySlug,
  importDraftBoardAsFirst,
  listUserBoards,
  moveOrSwapTile,
  reorderBoards,
  updateBoard,
  updateBoardShare,
  updateTile,
} from '@/lib/boardService';
import { getMinimumGridSize, isSafeHttpUrl } from '@/lib/boardShared';
import {
  addTileBodySchema,
  httpUrlSchema,
  loginBodySchema,
  updateTileBodySchema,
} from '@/lib/validation';
import {
  createEmptyDraftBoard,
  hasDraftContent,
  toConsolidationPayload,
} from '@/lib/localDraft';

describe('Tableros, tiles, drag & drop y compartir', () => {
  let handle: DatabaseHandle;
  let user1Id: string;
  let user2Id: string;
  let initialBoardId: string;

  beforeEach(async () => {
    handle = await createDatabaseHandle(':memory:');
    const r1 = await reserveUsername(handle, { word: 'zorro', bcryptCost: 4 });
    const c1 = await consolidateReservation(handle, {
      reservationId: r1.reservationId,
      board: {
        title: 'Tablero Inicial',
        theme: 'ocean',
        cols: 7,
        rows: 5,
        isPublic: false,
        tiles: [],
      },
    });
    user1Id = c1.userId;
    initialBoardId = c1.boardId;

    const r2 = await reserveUsername(handle, { word: 'buho', bcryptCost: 4 });
    const c2 = await consolidateReservation(handle, {
      reservationId: r2.reservationId,
      board: {
        title: 'Tablero Otro Usuario',
        theme: 'default',
        cols: 7,
        rows: 5,
        isPublic: false,
        tiles: [],
      },
    });
    user2Id = c2.userId;
  });

  afterEach(() => {
    handle.client.close();
  });

  it('valida URLs permitiendo solo http:// y https:// (bloquea javascript: y data:)', () => {
    expect(httpUrlSchema.safeParse('https://es.wikipedia.org').success).toBe(true);
    expect(httpUrlSchema.safeParse('http://ejemplo.es/recurso').success).toBe(true);
    expect(isSafeHttpUrl('https://es.wikipedia.org')).toBe(true);

    const dangerous = [
      'javascript:alert(1)',
      'JAVASCRIPT:void(0)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      'not-a-url',
    ];
    for (const url of dangerous) {
      expect(httpUrlSchema.safeParse(url).success).toBe(false);
      expect(isSafeHttpUrl(url)).toBe(false);
      expect(
        addTileBodySchema.safeParse({
          title: 'Malicioso',
          url,
          rowIndex: 0,
          colIndex: 0,
        }).success,
      ).toBe(false);
    }
  });

  it('crea, renombra, reordena, duplica y borra tableros aislando propietarios', async () => {
    const b2 = await createBoard(handle, user1Id, {
      title: 'Ciencias',
      theme: 'meadow',
      cols: 6,
      rows: 4,
    });
    expect(b2.position).toBe(1);

    // Otro usuario no puede editar ni borrar un tablero ajeno
    await expect(
      updateBoard(handle, user2Id, b2.id, { title: 'Hack' }),
    ).rejects.toThrow(BoardServiceError);
    await expect(deleteBoard(handle, user2Id, b2.id)).rejects.toThrow(
      BoardServiceError,
    );

    // Reordenar
    const reordered = await reorderBoards(handle, user1Id, [
      b2.id,
      initialBoardId,
    ]);
    expect(reordered.map((b) => b.id)).toEqual([b2.id, initialBoardId]);

    // Añadir tile y duplicar
    await addTile(handle, user1Id, b2.id, {
      title: 'Khan',
      url: 'https://es.khanacademy.org',
      iconType: 'favicon',
      iconValue: '',
      color: '#059669',
      rowIndex: 0,
      colIndex: 1,
    });

    const dup = await duplicateBoard(handle, user1Id, b2.id);
    expect(dup.id).not.toBe(b2.id);
    expect(dup.shareSlug).not.toBe(b2.shareSlug);
    expect(dup.isPublic).toBe(false);
    expect(dup.tiles).toHaveLength(1);

    await deleteBoard(handle, user1Id, dup.id);
    expect(await listUserBoards(handle, user1Id)).toHaveLength(2);
  });

  it('mueve tiles a celdas vacías e intercambia dos tiles atómicamente (drag & drop)', async () => {
    const t1 = await addTile(handle, user1Id, initialBoardId, {
      title: 'A',
      url: 'https://a.example.com',
      iconType: 'letter',
      iconValue: 'A',
      color: '#4f46e5',
      rowIndex: 0,
      colIndex: 0,
    });
    const t2 = await addTile(handle, user1Id, initialBoardId, {
      title: 'B',
      url: 'https://b.example.com',
      iconType: 'letter',
      iconValue: 'B',
      color: '#0284c7',
      rowIndex: 0,
      colIndex: 1,
    });

    // No permite añadir en celda ocupada
    await expect(
      addTile(handle, user1Id, initialBoardId, {
        title: 'Dup',
        url: 'https://dup.example.com',
        iconType: 'favicon',
        iconValue: '',
        color: '#334155',
        rowIndex: 0,
        colIndex: 0,
      }),
    ).rejects.toThrow(BoardServiceError);

    // Mover t1 a celda vacía (2, 3)
    let board = await moveOrSwapTile(handle, user1Id, initialBoardId, {
      tileId: t1.id,
      targetRow: 2,
      targetCol: 3,
    });
    expect(board.tiles.find((t) => t.id === t1.id)).toMatchObject({
      rowIndex: 2,
      colIndex: 3,
    });

    // Intercambiar t2 (0,1) con t1 (2,3)
    board = await moveOrSwapTile(handle, user1Id, initialBoardId, {
      tileId: t2.id,
      targetRow: 2,
      targetCol: 3,
    });
    expect(board.tiles.find((t) => t.id === t2.id)).toMatchObject({
      rowIndex: 2,
      colIndex: 3,
    });
    expect(board.tiles.find((t) => t.id === t1.id)).toMatchObject({
      rowIndex: 0,
      colIndex: 1,
    });

    // Editar título
    const updated = await updateTile(handle, user1Id, initialBoardId, t1.id, {
      title: 'A editado',
    });
    expect(updated.title).toBe('A editado');
  });

  it('comparte en solo lectura solo cuando isPublic=true e invalida el slug al regenerar', async () => {
    const privateBoard = await updateBoardShare(handle, user1Id, initialBoardId, {
      isPublic: false,
    });
    expect(await getPublicBoardBySlug(handle, privateBoard.shareSlug)).toBeNull();

    const shared = await updateBoardShare(handle, user1Id, initialBoardId, {
      isPublic: true,
    });
    const publicView = await getPublicBoardBySlug(handle, shared.shareSlug);
    expect(publicView).not.toBeNull();
    expect(publicView?.title).toBe('Tablero Inicial');
    expect(publicView?.ownerUsername).toBe('zorro1');

    const regenerated = await updateBoardShare(handle, user1Id, initialBoardId, {
      regenerateSlug: true,
    });
    expect(regenerated.shareSlug).not.toBe(shared.shareSlug);
    expect(await getPublicBoardBySlug(handle, shared.shareSlug)).toBeNull();
    expect(
      await getPublicBoardBySlug(handle, regenerated.shareSlug),
    ).not.toBeNull();
  });

  it('impide encoger la cuadrícula por debajo de los tiles ocupados', async () => {
    await addTile(handle, user1Id, initialBoardId, {
      title: 'Esquina',
      url: 'https://es.wikipedia.org',
      iconType: 'favicon',
      iconValue: '',
      color: '#4f46e5',
      rowIndex: 3, // requiere al menos 4 filas
      colIndex: 4, // requiere al menos 5 columnas
    });

    const board = (await listUserBoards(handle, user1Id))[0]!;
    expect(getMinimumGridSize(board.tiles)).toEqual({ minCols: 5, minRows: 4 });

    await expect(
      updateBoard(handle, user1Id, initialBoardId, { cols: 4 }),
    ).rejects.toThrow(BoardServiceError);
    await expect(
      updateBoard(handle, user1Id, initialBoardId, { rows: 3 }),
    ).rejects.toThrow(BoardServiceError);

    try {
      await updateBoard(handle, user1Id, initialBoardId, { cols: 4, rows: 3 });
      expect.unreachable('Debió lanzar GRID_TOO_SMALL');
    } catch (err) {
      expect(err).toBeInstanceOf(BoardServiceError);
      expect((err as BoardServiceError).code).toBe('GRID_TOO_SMALL');
      expect((err as BoardServiceError).httpStatus).toBe(409);
    }

    // Permitir encoger exactamente hasta el límite ocupado (5x4)
    const resized = await updateBoard(handle, user1Id, initialBoardId, {
      cols: 5,
      rows: 4,
    });
    expect(resized.cols).toBe(5);
    expect(resized.rows).toBe(4);
  });

  it('valida URL de icono cuando iconType es url y propaga isPublic en consolidación', () => {
    expect(
      addTileBodySchema.safeParse({
        title: 'Logo propio',
        url: 'https://ejemplo.es',
        iconType: 'url',
        iconValue: 'https://ejemplo.es/logo.png',
        rowIndex: 0,
        colIndex: 0,
      }).success,
    ).toBe(true);

    expect(
      addTileBodySchema.safeParse({
        title: 'Icono XSS',
        url: 'https://ejemplo.es',
        iconType: 'url',
        iconValue: 'javascript:alert(1)',
        rowIndex: 0,
        colIndex: 0,
      }).success,
    ).toBe(false);

    expect(
      updateTileBodySchema.safeParse({
        iconType: 'url',
        iconValue: 'data:image/svg+xml,<svg/>',
      }).success,
    ).toBe(false);

    const payload = toConsolidationPayload(
      {
        id: 'local-draft',
        title: 'Compartir directo',
        theme: 'ocean',
        cols: 7,
        rows: 5,
        tiles: [],
        updatedAt: Date.now(),
      },
      true,
    );
    expect(payload.isPublic).toBe(true);
  });

  it('conserva el borrador local como primer tablero al iniciar sesión y añade después los de la BD', async () => {
    const existing2 = await createBoard(handle, user1Id, {
      title: 'Segundo Existente',
      theme: 'meadow',
      cols: 6,
      rows: 4,
    });

    const imported = await importDraftBoardAsFirst(handle, user1Id, {
      title: 'Borrador en curso',
      theme: 'sunset',
      cols: 5,
      rows: 4,
      isPublic: false,
      tiles: [
        {
          title: 'Wikipedia',
          url: 'https://es.wikipedia.org',
          iconType: 'favicon',
          iconValue: '',
          color: '#334155',
          rowIndex: 0,
          colIndex: 0,
          position: 0,
        },
        // Celda duplicada: se ignora sin romper la importación
        {
          title: 'Duplicado',
          url: 'https://ejemplo.es',
          iconType: 'favicon',
          iconValue: '',
          color: '#4f46e5',
          rowIndex: 0,
          colIndex: 0,
          position: 1,
        },
        // Celda fuera de límites: se ignora sin romper la importación
        {
          title: 'Fuera',
          url: 'https://fuera.es',
          iconType: 'favicon',
          iconValue: '',
          color: '#0284c7',
          rowIndex: 9,
          colIndex: 9,
          position: 2,
        },
      ],
    });

    const boards = await listUserBoards(handle, user1Id);
    expect(boards.map((b) => b.id)).toEqual([
      imported.id,
      initialBoardId,
      existing2.id,
    ]);
    expect(boards.map((b) => b.position)).toEqual([0, 1, 2]);
    expect(boards[0]?.tiles).toHaveLength(1);
    expect(boards[0]?.tiles[0]?.title).toBe('Wikipedia');
    expect(boards[0]?.isPublic).toBe(false);

    // No altera los tableros de otro usuario
    const user2Boards = await listUserBoards(handle, user2Id);
    expect(user2Boards).toHaveLength(1);
    expect(user2Boards[0]?.position).toBe(0);
  });

  it('detecta cuándo un borrador local tiene contenido y valida draftBoard en login', () => {
    const empty = createEmptyDraftBoard();
    expect(hasDraftContent(empty)).toBe(false);

    expect(hasDraftContent({ ...empty, title: 'Mis clases' })).toBe(true);
    expect(hasDraftContent({ ...empty, theme: 'night' })).toBe(true);
    expect(hasDraftContent({ ...empty, cols: 6 })).toBe(true);
    expect(hasDraftContent({ ...empty, rows: 4 })).toBe(true);
    expect(
      hasDraftContent({
        ...empty,
        tiles: [
          {
            id: 't1',
            title: 'RAE',
            url: 'https://dle.rae.es',
            iconType: 'emoji',
            iconValue: '📚',
            color: '#0284c7',
            rowIndex: 0,
            colIndex: 0,
            position: 0,
          },
        ],
      }),
    ).toBe(true);

    // Login sin borrador sigue siendo válido
    expect(
      loginBodySchema.safeParse({ username: 'zorro1', pin: '1234' }).success,
    ).toBe(true);

    // Login con borrador válido
    expect(
      loginBodySchema.safeParse({
        username: 'zorro1',
        pin: '1234',
        draftBoard: toConsolidationPayload(empty, false),
      }).success,
    ).toBe(true);

    // Login rechaza URLs peligrosas dentro del borrador
    expect(
      loginBodySchema.safeParse({
        username: 'zorro1',
        pin: '1234',
        draftBoard: {
          title: 'XSS',
          theme: 'ocean',
          cols: 7,
          rows: 5,
          isPublic: false,
          tiles: [
            {
              title: 'Mal',
              url: 'javascript:alert(1)',
              iconType: 'favicon',
              iconValue: '',
              color: '#334155',
              rowIndex: 0,
              colIndex: 0,
              position: 0,
            },
          ],
        },
      }).success,
    ).toBe(false);
  });
});
