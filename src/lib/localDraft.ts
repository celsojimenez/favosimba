import type { BoardItem, TileItem } from './boardShared';

const DRAFT_STORAGE_KEY = 'favosimba:local_draft:v1';

export interface LocalDraftBoard {
  id: string;
  title: string;
  theme: string;
  cols: number;
  rows: number;
  tiles: TileItem[];
  updatedAt: number;
}

export function createEmptyDraftBoard(): LocalDraftBoard {
  return {
    id: 'local-draft',
    title: 'Mi primer tablero',
    theme: 'ocean',
    cols: 7,
    rows: 5,
    tiles: [],
    updatedAt: Date.now(),
  };
}

export function loadLocalDraft(): LocalDraftBoard {
  if (typeof window === 'undefined') return createEmptyDraftBoard();
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return createEmptyDraftBoard();
    const parsed = JSON.parse(raw) as Partial<LocalDraftBoard>;
    if (!parsed || typeof parsed.title !== 'string') {
      return createEmptyDraftBoard();
    }
    return {
      id: 'local-draft',
      title: parsed.title.trim() || 'Mi primer tablero',
      theme: typeof parsed.theme === 'string' ? parsed.theme : 'ocean',
      cols:
        typeof parsed.cols === 'number' && parsed.cols >= 1 && parsed.cols <= 20
          ? parsed.cols
          : 7,
      rows:
        typeof parsed.rows === 'number' && parsed.rows >= 1 && parsed.rows <= 20
          ? parsed.rows
          : 5,
      tiles: Array.isArray(parsed.tiles) ? parsed.tiles : [],
      updatedAt:
        typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return createEmptyDraftBoard();
  }
}

export function saveLocalDraft(draft: LocalDraftBoard): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // Silenciar errores de cuota en navegadores con modo privado estricto
  }
}

export function clearLocalDraft(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function draftToBoardItem(draft: LocalDraftBoard): BoardItem {
  return {
    id: draft.id,
    title: draft.title,
    shareSlug: '',
    isPublic: false,
    theme: draft.theme,
    cols: draft.cols,
    rows: draft.rows,
    position: 0,
    createdAt: draft.updatedAt,
    updatedAt: draft.updatedAt,
    tiles: draft.tiles,
  };
}

export function toConsolidationPayload(
  draft: LocalDraftBoard,
  isPublic: boolean = false,
) {
  return {
    title: draft.title.trim() || 'Mi primer tablero',
    theme: draft.theme,
    cols: draft.cols,
    rows: draft.rows,
    isPublic,
    tiles: draft.tiles.map((t, index) => ({
      title: t.title,
      url: t.url,
      iconType: t.iconType,
      iconValue: t.iconValue,
      color: t.color,
      rowIndex: t.rowIndex,
      colIndex: t.colIndex,
      position: index,
    })),
  };
}
