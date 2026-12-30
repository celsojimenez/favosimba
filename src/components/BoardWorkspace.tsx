'use client';

import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  LogOut,
  Plus,
  Save,
  Settings2,
  Share2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  QUICK_EXAMPLES,
  findFirstEmptyCell,
  getMinimumGridSize,
  type BoardItem,
  type TileItem,
} from '@/lib/boardShared';
import {
  clearLocalDraft,
  createEmptyDraftBoard,
  draftToBoardItem,
  hasDraftContent,
  loadLocalDraft,
  saveLocalDraft,
  toConsolidationPayload,
  type LocalDraftBoard,
} from '@/lib/localDraft';
import { BoardGrid } from './BoardGrid';
import { BoardSettingsModal } from './BoardSettingsModal';
import { ConfirmModal } from './ConfirmModal';
import { LoginModal } from './LoginModal';
import { RegisterCard, type ActiveReservation } from './RegisterCard';
import { ShareModal } from './ShareModal';
import { TileModal } from './TileModal';

interface AuthenticatedUser {
  userId: string;
  username: string;
}

export function BoardWorkspace() {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [reservation, setReservation] = useState<ActiveReservation | null>(null);
  const [loading, setLoading] = useState(true);

  const [draft, setDraft] = useState<LocalDraftBoard>(() => createEmptyDraftBoard());
  const [boards, setBoards] = useState<BoardItem[]>([]);
  const [activeBoardId, setActiveBoardId] = useState<string>('');

  const [showRegisterCard, setShowRegisterCard] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [showBoardModal, setShowBoardModal] = useState<'create' | 'edit' | null>(null);
  const [showShareModal, setShowShareModal] = useState(false);
  const [confirmDeleteBoard, setConfirmDeleteBoard] = useState(false);

  const [tileModalState, setTileModalState] = useState<{
    mode: 'create' | 'edit';
    rowIndex: number;
    colIndex: number;
    tile?: TileItem;
  } | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [openShareAfterConsolidate, setOpenShareAfterConsolidate] = useState(false);

  function showNotice(msg: string) {
    setNotice(msg);
    setTimeout(() => {
      setNotice((current) => (current === msg ? null : current));
    }, 3500);
  }

  async function fetchServerBoards(preferredId?: string): Promise<BoardItem[]> {
    const res = await fetch('/api/boards');
    if (!res.ok) return [];
    const data = (await res.json()) as { boards: BoardItem[] };
    setBoards(data.boards);
    if (data.boards.length === 0) {
      setActiveBoardId('');
      return [];
    }
    const found = preferredId
      ? data.boards.find((b) => b.id === preferredId)
      : undefined;
    setActiveBoardId(found ? found.id : data.boards[0]!.id);
    return data.boards;
  }

  useEffect(() => {
    const initialDraft = loadLocalDraft();
    setDraft(initialDraft);

    let active = true;
    fetch('/api/auth/me')
      .then((res) => (res.ok ? res.json() : null))
      .then(async (data) => {
        if (!active || !data) return;
        if (data.state === 'authenticated') {
          setUser({ userId: data.userId, username: data.username });
          await fetchServerBoards();
        } else if (data.state === 'reserved') {
          setReservation({
            reservationId: data.reservationId,
            username: data.username,
            word: data.word,
            seqNumber: data.seqNumber,
            expiresAt: data.expiresAt,
          });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const isAuthenticated = Boolean(user);
  const activeBoard: BoardItem | null = isAuthenticated
    ? boards.find((b) => b.id === activeBoardId) ?? boards[0] ?? null
    : draftToBoardItem(draft);

  function updateDraft(next: LocalDraftBoard) {
    setDraft(next);
    saveLocalDraft(next);
  }

  // ---- Auth flows ----
  async function handleCreateUser() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/reserve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message ?? 'No se pudo reservar un usuario.');
        return;
      }
      setReservation({
        reservationId: data.reservationId,
        username: data.username,
        word: data.word,
        seqNumber: data.seqNumber,
        pin: data.pin,
        expiresAt: data.expiresAt,
      });
      setShowRegisterCard(true);
    } catch {
      setError('Error de conexión. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSwapWord() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/swap-word', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message ?? 'No se pudo cambiar la palabra.');
        return;
      }
      setReservation({
        reservationId: data.reservationId,
        username: data.username,
        word: data.word,
        seqNumber: data.seqNumber,
        pin: data.pin,
        expiresAt: data.expiresAt,
      });
    } catch {
      setError('Error de conexión al cambiar palabra.');
    } finally {
      setBusy(false);
    }
  }

  async function handleConsolidateDraft() {
    setBusy(true);
    setError(null);
    const shouldMakePublic = openShareAfterConsolidate;
    try {
      const res = await fetch('/api/auth/consolidate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          board: toConsolidationPayload(draft, shouldMakePublic),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message ?? 'No se pudo guardar el tablero.');
        if (res.status === 410 || res.status === 404) {
          setReservation(null);
          setShowRegisterCard(false);
        }
        return;
      }
      clearLocalDraft();
      setReservation(null);
      setShowRegisterCard(false);
      setUser({ userId: data.userId, username: data.username });
      await fetchServerBoards(data.boardId);
      showNotice(
        shouldMakePublic
          ? `Cuenta ${data.username} creada y tablero publicado para compartir.`
          : `Cuenta ${data.username} creada y tablero guardado.`,
      );
      if (shouldMakePublic) {
        setOpenShareAfterConsolidate(false);
        setShowShareModal(true);
      }
    } catch {
      setError('Error de conexión al guardar la cuenta.');
    } finally {
      setBusy(false);
    }
  }

  async function handleLogin(username: string, pin: string) {
    setBusy(true);
    setError(null);
    const shouldImportDraft = hasDraftContent(draft);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          pin,
          ...(shouldImportDraft
            ? { draftBoard: toConsolidationPayload(draft, false) }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message ?? 'No se pudo iniciar sesión.');
        return;
      }
      const importedBoardId =
        typeof data.importedBoardId === 'string'
          ? data.importedBoardId
          : undefined;
      if (importedBoardId) {
        clearLocalDraft();
        setDraft(createEmptyDraftBoard());
      }
      setUser({ userId: data.userId, username: data.username });
      setReservation(null);
      setShowLoginModal(false);
      const loadedBoards = await fetchServerBoards(importedBoardId);
      if (importedBoardId) {
        const previousCount = Math.max(0, loadedBoards.length - 1);
        showNotice(
          previousCount > 0
            ? `Sesión iniciada como ${data.username}. Tu borrador se ha guardado junto a tus ${previousCount} ${previousCount === 1 ? 'tablero existente' : 'tableros existentes'}.`
            : `Sesión iniciada como ${data.username}. Tu borrador se ha guardado en tu cuenta.`,
        );
      } else {
        showNotice(`Sesión iniciada como ${data.username}.`);
      }
    } catch {
      setError('Error de conexión al iniciar sesión.');
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setReservation(null);
    setBoards([]);
    setActiveBoardId('');
    setShowRegisterCard(false);
    setShowShareModal(false);
    setDraft(loadLocalDraft());
    showNotice('Sesión cerrada.');
  }

  // ---- Board actions ----
  async function handleSaveBoardSettings(data: {
    title: string;
    theme: string;
    cols: number;
    rows: number;
  }) {
    if (!isAuthenticated) {
      if (showBoardModal === 'edit') {
        const { minCols, minRows } = getMinimumGridSize(draft.tiles);
        if (data.cols < minCols || data.rows < minRows) {
          setError(
            `No puedes reducir la cuadrícula por debajo de ${minCols}×${minRows} porque hay enlaces ocupando esas celdas.`,
          );
          return;
        }
      }
      updateDraft({
        ...draft,
        title: data.title,
        theme: data.theme,
        cols: data.cols,
        rows: data.rows,
        updatedAt: Date.now(),
      });
      setShowBoardModal(null);
      showNotice('Cambios guardados en tu borrador local.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      if (showBoardModal === 'create') {
        const res = await fetch('/api/boards', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        });
        const json = await res.json();
        if (!res.ok) {
          setError(json.message ?? 'No se pudo crear el tablero.');
          return;
        }
        setBoards((prev) => [...prev, json.board]);
        setActiveBoardId(json.board.id);
        setShowBoardModal(null);
        showNotice(`Tablero «${json.board.title}» creado.`);
      } else if (activeBoard) {
        const res = await fetch(`/api/boards/${activeBoard.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        });
        const json = await res.json();
        if (!res.ok) {
          setError(json.message ?? 'No se pudo actualizar el tablero.');
          return;
        }
        setBoards((prev) =>
          prev.map((b) => (b.id === json.board.id ? json.board : b)),
        );
        setShowBoardModal(null);
        showNotice('Tablero actualizado.');
      }
    } catch {
      setError('Error de conexión al guardar el tablero.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDuplicateBoard() {
    if (!isAuthenticated || !activeBoard) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/boards/${activeBoard.id}/duplicate`, {
        method: 'POST',
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message ?? 'No se pudo duplicar el tablero.');
        return;
      }
      setBoards((prev) => [...prev, json.board]);
      setActiveBoardId(json.board.id);
      showNotice('Tablero duplicado.');
    } catch {
      setError('Error de conexión al duplicar.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteBoard() {
    if (!isAuthenticated || !activeBoard) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/boards/${activeBoard.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(json.message ?? 'No se pudo borrar el tablero.');
        return;
      }
      const next = boards.filter((b) => b.id !== activeBoard.id);
      setBoards(next);
      setActiveBoardId(next[0]?.id ?? '');
      setConfirmDeleteBoard(false);
      showNotice('Tablero borrado.');
    } catch {
      setError('Error de conexión al borrar.');
    } finally {
      setBusy(false);
    }
  }

  async function handleShiftBoard(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= boards.length) return;
    const next = boards.slice();
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(target, 0, moved);
    setBoards(next);

    try {
      const res = await fetch('/api/boards/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderedIds: next.map((b) => b.id) }),
      });
      if (res.ok) {
        const json = await res.json();
        setBoards(json.boards);
      }
    } catch {
      // Silenciar y recargar estado consistente si falla
      await fetchServerBoards(activeBoardId);
    }
  }

  // ---- Tile actions ----
  async function handleSaveTile(data: {
    title: string;
    url: string;
    iconType: 'favicon' | 'emoji' | 'letter' | 'url';
    iconValue: string;
    color: string;
    rowIndex: number;
    colIndex: number;
  }) {
    if (!activeBoard || !tileModalState) return;

    if (!isAuthenticated) {
      if (tileModalState.mode === 'create') {
        const newTile: TileItem = {
          id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          title: data.title,
          url: data.url,
          iconType: data.iconType,
          iconValue: data.iconValue,
          color: data.color,
          rowIndex: data.rowIndex,
          colIndex: data.colIndex,
          position: data.rowIndex * draft.cols + data.colIndex,
        };
        updateDraft({
          ...draft,
          tiles: [...draft.tiles, newTile],
          updatedAt: Date.now(),
        });
      } else if (tileModalState.tile) {
        updateDraft({
          ...draft,
          tiles: draft.tiles.map((t) =>
            t.id === tileModalState.tile!.id
              ? {
                  ...t,
                  title: data.title,
                  url: data.url,
                  iconType: data.iconType,
                  iconValue: data.iconValue,
                  color: data.color,
                }
              : t,
          ),
          updatedAt: Date.now(),
        });
      }
      setTileModalState(null);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      if (tileModalState.mode === 'create') {
        const res = await fetch(`/api/boards/${activeBoard.id}/tiles`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        });
        const json = await res.json();
        if (!res.ok) {
          setError(json.message ?? 'No se pudo añadir el enlace.');
          return;
        }
        setBoards((prev) =>
          prev.map((b) =>
            b.id === activeBoard.id
              ? { ...b, tiles: [...b.tiles, json.tile] }
              : b,
          ),
        );
      } else if (tileModalState.tile) {
        const res = await fetch(
          `/api/boards/${activeBoard.id}/tiles/${tileModalState.tile.id}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              title: data.title,
              url: data.url,
              iconType: data.iconType,
              iconValue: data.iconValue,
              color: data.color,
            }),
          },
        );
        const json = await res.json();
        if (!res.ok) {
          setError(json.message ?? 'No se pudo actualizar el enlace.');
          return;
        }
        setBoards((prev) =>
          prev.map((b) =>
            b.id === activeBoard.id
              ? {
                  ...b,
                  tiles: b.tiles.map((t) =>
                    t.id === json.tile.id ? json.tile : t,
                  ),
                }
              : b,
          ),
        );
      }
      setTileModalState(null);
    } catch {
      setError('Error de conexión al guardar el enlace.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteTile() {
    if (!activeBoard || !tileModalState?.tile) return;
    const tileId = tileModalState.tile.id;

    if (!isAuthenticated) {
      updateDraft({
        ...draft,
        tiles: draft.tiles.filter((t) => t.id !== tileId),
        updatedAt: Date.now(),
      });
      setTileModalState(null);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/boards/${activeBoard.id}/tiles/${tileId}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(json.message ?? 'No se pudo borrar el enlace.');
        return;
      }
      setBoards((prev) =>
        prev.map((b) =>
          b.id === activeBoard.id
            ? { ...b, tiles: b.tiles.filter((t) => t.id !== tileId) }
            : b,
        ),
      );
      setTileModalState(null);
    } catch {
      setError('Error de conexión al borrar el enlace.');
    } finally {
      setBusy(false);
    }
  }

  async function handleMoveTile(
    tileId: string,
    targetRow: number,
    targetCol: number,
  ) {
    if (!activeBoard) return;

    const source = activeBoard.tiles.find((t) => t.id === tileId);
    if (!source) return;
    if (source.rowIndex === targetRow && source.colIndex === targetCol) return;

    const target = activeBoard.tiles.find(
      (t) => t.rowIndex === targetRow && t.colIndex === targetCol,
    );

    const swapLocally = (tiles: TileItem[]) =>
      tiles.map((t) => {
        if (t.id === source.id) {
          return {
            ...t,
            rowIndex: targetRow,
            colIndex: targetCol,
            position: targetRow * activeBoard.cols + targetCol,
          };
        }
        if (target && t.id === target.id) {
          return {
            ...t,
            rowIndex: source.rowIndex,
            colIndex: source.colIndex,
            position: source.rowIndex * activeBoard.cols + source.colIndex,
          };
        }
        return t;
      });

    if (!isAuthenticated) {
      updateDraft({
        ...draft,
        tiles: swapLocally(draft.tiles),
        updatedAt: Date.now(),
      });
      return;
    }

    // Actualización optimista inmediata
    const previousBoards = boards;
    setBoards((prev) =>
      prev.map((b) =>
        b.id === activeBoard.id ? { ...b, tiles: swapLocally(b.tiles) } : b,
      ),
    );

    try {
      const res = await fetch(`/api/boards/${activeBoard.id}/tiles/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tileId, targetRow, targetCol }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBoards(previousBoards);
        setError(json.message ?? 'No se pudo mover el enlace.');
        return;
      }
      setBoards((prev) =>
        prev.map((b) => (b.id === json.board.id ? json.board : b)),
      );
    } catch {
      setBoards(previousBoards);
      setError('Error de conexión al mover el enlace.');
    }
  }

  async function handleQuickAddExample(example: (typeof QUICK_EXAMPLES)[number]) {
    if (!activeBoard) return;
    const cell = findFirstEmptyCell(
      activeBoard.tiles,
      activeBoard.cols,
      activeBoard.rows,
    );
    if (!cell) {
      setError('No quedan celdas libres en este tablero.');
      return;
    }

    if (!isAuthenticated) {
      updateDraft({
        ...draft,
        tiles: [
          ...draft.tiles,
          {
            id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            title: example.title,
            url: example.url,
            iconType: example.iconType,
            iconValue: example.iconValue,
            color: example.color,
            rowIndex: cell.rowIndex,
            colIndex: cell.colIndex,
            position: cell.rowIndex * draft.cols + cell.colIndex,
          },
        ],
        updatedAt: Date.now(),
      });
      return;
    }

    setBusy(true);
    try {
      const res = await fetch(`/api/boards/${activeBoard.id}/tiles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: example.title,
          url: example.url,
          iconType: example.iconType,
          iconValue: example.iconValue,
          color: example.color,
          rowIndex: cell.rowIndex,
          colIndex: cell.colIndex,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setBoards((prev) =>
          prev.map((b) =>
            b.id === activeBoard.id
              ? { ...b, tiles: [...b.tiles, json.tile] }
              : b,
          ),
        );
      }
    } finally {
      setBusy(false);
    }
  }

  // ---- Share flows ----
  async function handleOpenShare() {
    if (!isAuthenticated) {
      setOpenShareAfterConsolidate(true);
      if (reservation) {
        setShowRegisterCard(true);
      } else {
        await handleCreateUser();
      }
      return;
    }

    if (activeBoard && !activeBoard.isPublic) {
      const ok = await handleUpdateShare({ isPublic: true });
      if (!ok) return;
      showNotice('Acceso público activado para compartir el tablero.');
    }

    setShowShareModal(true);
  }

  async function handleUpdateShare(patch: {
    isPublic?: boolean;
    regenerateSlug?: boolean;
  }): Promise<boolean> {
    if (!activeBoard || !isAuthenticated) return false;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/boards/${activeBoard.id}/share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message ?? 'No se pudo actualizar el enlace compartido.');
        return false;
      }
      setBoards((prev) =>
        prev.map((b) => (b.id === json.board.id ? json.board : b)),
      );
      if (patch.regenerateSlug) showNotice('Enlace regenerado.');
      return true;
    } catch {
      setError('Error de conexión al compartir.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Cabecera */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-lg font-bold text-white shadow-xs">
              F
            </div>
            <div>
              <h1 className="text-lg font-bold leading-tight text-slate-900">
                Favosimba
              </h1>
              <p className="text-xs text-slate-500">
                {user
                  ? `Conectado como ${user.username}`
                  : reservation
                    ? `Borrador · reserva ${reservation.username}`
                    : 'Modo borrador local (sin gastar usuario)'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {user ? (
              <>
                <span className="hidden rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 font-mono text-sm font-semibold text-emerald-800 sm:inline-flex">
                  {user.username}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-800 transition hover:bg-slate-50"
                >
                  <LogOut className="h-4 w-4" />
                  Salir
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={
                    reservation
                      ? () => setShowRegisterCard(true)
                      : handleCreateUser
                  }
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-60"
                >
                  {reservation ? `Ver ${reservation.username}` : 'Crear usuario'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setError(null);
                    setShowLoginModal(true);
                  }}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 transition hover:bg-slate-50 disabled:opacity-60"
                >
                  Iniciar sesión
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
        {/* Banner de borrador local */}
        {!loading && !user && (
          <div className="flex flex-col gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 px-4 py-3.5 text-sm text-indigo-950 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
              <p>
                Estás probando en <strong>borrador local</strong>: aún no has
                gastado ningún nombre de usuario. Cuando quieras guardarlo o
                compartirlo, pulsa <strong>«Crear usuario»</strong> o{' '}
                <strong>«Iniciar sesión»</strong> y tu tablero se conservará en
                tu cuenta.
              </p>
            </div>
            {reservation && (
              <button
                type="button"
                disabled={busy}
                onClick={handleConsolidateDraft}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                Guardar en {reservation.username}
              </button>
            )}
          </div>
        )}

        {notice && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-900">
            {notice}
          </div>
        )}

        {error && !showLoginModal && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800"
          >
            {error}
          </div>
        )}

        {/* Pestañas de tableros (usuarios autenticados) */}
        {isAuthenticated && (
          <div className="flex flex-wrap items-center gap-2">
            {boards.map((b, idx) => {
              const selected = b.id === activeBoard?.id;
              return (
                <div
                  key={b.id}
                  className={`inline-flex items-center rounded-xl border transition ${
                    selected
                      ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {selected && boards.length > 1 && idx > 0 && (
                    <button
                      type="button"
                      onClick={() => handleShiftBoard(idx, -1)}
                      aria-label="Mover tablero a la izquierda"
                      className="pl-2 pr-0.5 py-2 opacity-80 hover:opacity-100"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveBoardId(b.id)}
                    className="px-3.5 py-2 text-sm font-semibold"
                  >
                    {b.title}
                  </button>
                  {selected && boards.length > 1 && idx < boards.length - 1 && (
                    <button
                      type="button"
                      onClick={() => handleShiftBoard(idx, 1)}
                      aria-label="Mover tablero a la derecha"
                      className="pr-2 pl-0.5 py-2 opacity-80 hover:opacity-100"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  )}
                </div>
              );
            })}

            <button
              type="button"
              onClick={() => setShowBoardModal('create')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 transition hover:border-indigo-400 hover:text-indigo-600"
            >
              <Plus className="h-4 w-4" />
              Nuevo tablero
            </button>
          </div>
        )}

        {/* Barra del tablero activo */}
        {loading ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
            Cargando tu espacio...
          </div>
        ) : activeBoard ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                  {activeBoard.title}
                </h2>
                <p className="text-xs text-slate-500">
                  {activeBoard.tiles.length}{' '}
                  {activeBoard.tiles.length === 1 ? 'enlace' : 'enlaces'} ·{' '}
                  {activeBoard.cols}×{activeBoard.rows} · Arrastra los bloques
                  para moverlos o intercambiarlos
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const cell = findFirstEmptyCell(
                      activeBoard.tiles,
                      activeBoard.cols,
                      activeBoard.rows,
                    );
                    if (!cell) {
                      setError('No quedan celdas libres en este tablero.');
                      return;
                    }
                    setTileModalState({
                      mode: 'create',
                      rowIndex: cell.rowIndex,
                      colIndex: cell.colIndex,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-slate-800"
                >
                  <Plus className="h-4 w-4" />
                  Añadir enlace
                </button>

                <button
                  type="button"
                  onClick={() => setShowBoardModal('edit')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  <Settings2 className="h-4 w-4" />
                  Editar
                </button>

                {isAuthenticated && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleDuplicateBoard}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                      title="Duplicar tablero"
                    >
                      <Copy className="h-4 w-4" />
                      <span className="hidden sm:inline">Duplicar</span>
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmDeleteBoard(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-50"
                      title="Borrar tablero"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                )}

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleOpenShare}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-100"
                >
                  <Share2 className="h-4 w-4" />
                  Compartir
                </button>
              </div>
            </div>

            {/* Ejemplos rápidos cuando el tablero está vacío */}
            {activeBoard.tiles.length === 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-3 text-sm text-slate-600">
                <span className="font-medium text-slate-800">
                  Empieza en 1 clic:
                </span>
                {QUICK_EXAMPLES.map((ex) => (
                  <button
                    key={ex.url}
                    type="button"
                    onClick={() => handleQuickAddExample(ex)}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
                  >
                    + {ex.title}
                  </button>
                ))}
              </div>
            )}

            {/* Cuadrícula drag & drop */}
            <BoardGrid
              board={activeBoard}
              onAddTileAt={(rowIndex, colIndex) =>
                setTileModalState({ mode: 'create', rowIndex, colIndex })
              }
              onEditTile={(tile) =>
                setTileModalState({
                  mode: 'edit',
                  rowIndex: tile.rowIndex,
                  colIndex: tile.colIndex,
                  tile,
                })
              }
              onMoveTile={handleMoveTile}
            />
          </>
        ) : (
          <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-12 text-center">
            <h2 className="text-xl font-bold text-slate-900">
              Aún no tienes tableros
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Crea tu primer tablero para empezar a organizar tus enlaces.
            </p>
            <button
              type="button"
              onClick={() => setShowBoardModal('create')}
              className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              Crear primer tablero
            </button>
          </div>
        )}
      </main>

      {/* Modales */}
      {showRegisterCard && reservation && (
        <RegisterCard
          reservation={reservation}
          busy={busy}
          onSwapWord={handleSwapWord}
          onConsolidateDemo={handleConsolidateDraft}
          onClose={() => {
            setShowRegisterCard(false);
            setOpenShareAfterConsolidate(false);
          }}
        />
      )}

      {showLoginModal && (
        <LoginModal
          busy={busy}
          error={error}
          hasDraft={hasDraftContent(draft)}
          onSubmit={handleLogin}
          onClose={() => setShowLoginModal(false)}
        />
      )}

      {showBoardModal && (() => {
        const bounds =
          showBoardModal === 'edit' && activeBoard
            ? getMinimumGridSize(activeBoard.tiles)
            : { minCols: 1, minRows: 1 };
        return (
          <BoardSettingsModal
            mode={showBoardModal}
            initialTitle={showBoardModal === 'edit' ? activeBoard?.title : ''}
            initialTheme={showBoardModal === 'edit' ? activeBoard?.theme : 'ocean'}
            initialCols={showBoardModal === 'edit' ? activeBoard?.cols : 7}
            initialRows={showBoardModal === 'edit' ? activeBoard?.rows : 5}
            minCols={bounds.minCols}
            minRows={bounds.minRows}
            busy={busy}
            onSave={handleSaveBoardSettings}
            onClose={() => setShowBoardModal(null)}
          />
        );
      })()}

      {tileModalState && (
        <TileModal
          mode={tileModalState.mode}
          initialTile={tileModalState.tile}
          targetRow={tileModalState.rowIndex}
          targetCol={tileModalState.colIndex}
          busy={busy}
          onSave={handleSaveTile}
          onDelete={
            tileModalState.mode === 'edit' ? handleDeleteTile : undefined
          }
          onClose={() => setTileModalState(null)}
        />
      )}

      {showShareModal && activeBoard && isAuthenticated && (
        <ShareModal
          board={activeBoard}
          busy={busy}
          onTogglePublic={(isPublic) => handleUpdateShare({ isPublic })}
          onRegenerateSlug={() => handleUpdateShare({ regenerateSlug: true })}
          onClose={() => setShowShareModal(false)}
        />
      )}

      {confirmDeleteBoard && activeBoard && (
        <ConfirmModal
          title="Borrar tablero"
          description={`¿Seguro que quieres borrar «${activeBoard.title}» y todos sus enlaces? Esta acción no se puede deshacer.`}
          confirmLabel="Sí, borrar"
          busy={busy}
          onConfirm={handleDeleteBoard}
          onClose={() => setConfirmDeleteBoard(false)}
        />
      )}
    </div>
  );
}
