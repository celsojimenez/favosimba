export interface TileItem {
  id: string;
  boardId?: string;
  title: string;
  url: string;
  iconType: 'favicon' | 'emoji' | 'letter' | 'url';
  iconValue: string;
  color: string;
  rowIndex: number;
  colIndex: number;
  position: number;
}

export interface BoardItem {
  id: string;
  title: string;
  shareSlug: string;
  isPublic: boolean;
  theme: string;
  cols: number;
  rows: number;
  position: number;
  createdAt: number;
  updatedAt: number;
  tiles: TileItem[];
}

export interface BoardThemeOption {
  id: string;
  label: string;
  surfaceClass: string;
  swatchClass: string;
}

export const BOARD_THEMES: BoardThemeOption[] = [
  {
    id: 'default',
    label: 'Pizarra clara',
    surfaceClass: 'bg-slate-100/90',
    swatchClass: 'bg-slate-200',
  },
  {
    id: 'ocean',
    label: 'Océano suave',
    surfaceClass: 'bg-gradient-to-br from-sky-100 via-blue-50 to-indigo-100',
    swatchClass: 'bg-gradient-to-br from-sky-300 to-indigo-400',
  },
  {
    id: 'meadow',
    label: 'Menta',
    surfaceClass: 'bg-gradient-to-br from-emerald-100 via-teal-50 to-cyan-100',
    swatchClass: 'bg-gradient-to-br from-emerald-300 to-teal-400',
  },
  {
    id: 'sunset',
    label: 'Atardecer',
    surfaceClass: 'bg-gradient-to-br from-amber-100 via-orange-50 to-rose-100',
    swatchClass: 'bg-gradient-to-br from-amber-300 to-rose-400',
  },
  {
    id: 'lavender',
    label: 'Lavanda',
    surfaceClass: 'bg-gradient-to-br from-violet-100 via-purple-50 to-fuchsia-100',
    swatchClass: 'bg-gradient-to-br from-violet-300 to-fuchsia-400',
  },
  {
    id: 'night',
    label: 'Noche',
    surfaceClass: 'bg-gradient-to-br from-slate-800 via-slate-900 to-indigo-950',
    swatchClass: 'bg-gradient-to-br from-slate-700 to-indigo-900',
  },
];

export const TILE_COLORS = [
  '#4f46e5', // Indigo
  '#0284c7', // Sky
  '#059669', // Emerald
  '#d97706', // Amber
  '#e11d48', // Rose
  '#7c3aed', // Violet
  '#0f766e', // Teal
  '#334155', // Slate
] as const;

export const QUICK_EXAMPLES: Array<{
  title: string;
  url: string;
  color: string;
  iconType: 'emoji' | 'favicon';
  iconValue: string;
}> = [
  {
    title: 'Wikipedia',
    url: 'https://es.wikipedia.org',
    color: '#334155',
    iconType: 'favicon',
    iconValue: '',
  },
  {
    title: 'RAE Diccionario',
    url: 'https://dle.rae.es',
    color: '#0284c7',
    iconType: 'emoji',
    iconValue: '📚',
  },
  {
    title: 'Khan Academy',
    url: 'https://es.khanacademy.org',
    color: '#059669',
    iconType: 'favicon',
    iconValue: '',
  },
  {
    title: 'GeoGebra',
    url: 'https://www.geogebra.org',
    color: '#4f46e5',
    iconType: 'emoji',
    iconValue: '📐',
  },
];

export function getThemeOption(themeId: string): BoardThemeOption {
  return BOARD_THEMES.find((t) => t.id === themeId) ?? BOARD_THEMES[0]!;
}

export function isDarkTheme(themeId: string): boolean {
  return themeId === 'night';
}

export function getSafeDisplayUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function getSafeFaviconUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(parsed.hostname)}&sz=64`;
  } catch {
    return null;
  }
}

export function getTileFallbackLabel(tile: Pick<TileItem, 'title' | 'url'>): string {
  const cleanTitle = tile.title.trim();
  if (cleanTitle) return cleanTitle.slice(0, 2).toUpperCase();
  const host = getSafeDisplayUrl(tile.url);
  if (host) return host.slice(0, 2).toUpperCase();
  return '★';
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalizeUrlInput(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

export function findFirstEmptyCell(
  tiles: Pick<TileItem, 'rowIndex' | 'colIndex'>[],
  cols: number,
  rows: number,
): { rowIndex: number; colIndex: number } | null {
  const occupied = new Set(tiles.map((t) => `${t.rowIndex}:${t.colIndex}`));
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (!occupied.has(`${r}:${c}`)) {
        return { rowIndex: r, colIndex: c };
      }
    }
  }
  return null;
}

/**
 * Calcula las dimensiones mínimas (cols, rows) necesarias para no dejar fuera
 * ningún enlace existente al redimensionar la cuadrícula.
 */
export function getMinimumGridSize(
  tiles: Pick<TileItem, 'rowIndex' | 'colIndex'>[],
): { minCols: number; minRows: number } {
  let minCols = 1;
  let minRows = 1;
  for (const tile of tiles) {
    if (tile.colIndex + 1 > minCols) minCols = tile.colIndex + 1;
    if (tile.rowIndex + 1 > minRows) minRows = tile.rowIndex + 1;
  }
  return { minCols, minRows };
}

export function cellId(rowIndex: number, colIndex: number): string {
  return `cell-${rowIndex}-${colIndex}`;
}

export function parseCellId(id: string): { rowIndex: number; colIndex: number } | null {
  const match = /^cell-(\d+)-(\d+)$/.exec(id);
  if (!match) return null;
  const rowIndex = Number.parseInt(match[1] ?? '', 10);
  const colIndex = Number.parseInt(match[2] ?? '', 10);
  if (!Number.isFinite(rowIndex) || !Number.isFinite(colIndex)) return null;
  return { rowIndex, colIndex };
}
