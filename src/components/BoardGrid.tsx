'use client';

import { useState } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { Pencil, Plus } from 'lucide-react';
import {
  cellId,
  getSafeDisplayUrl,
  getThemeOption,
  isDarkTheme,
  isSafeHttpUrl,
  parseCellId,
  type BoardItem,
  type TileItem,
} from '@/lib/boardShared';
import { FaviconImage } from './FaviconImage';

interface BoardGridProps {
  board: BoardItem;
  readOnly?: boolean;
  onAddTileAt?: (rowIndex: number, colIndex: number) => void;
  onEditTile?: (tile: TileItem) => void;
  onMoveTile?: (tileId: string, targetRow: number, targetCol: number) => void;
}

function TileVisual({
  tile,
  readOnly,
  isDraggingOverlay = false,
  onEdit,
}: {
  tile: TileItem;
  readOnly?: boolean;
  isDraggingOverlay?: boolean;
  onEdit?: () => void;
}) {
  const safeHref = isSafeHttpUrl(tile.url) ? tile.url : undefined;
  const label = tile.title.trim() || getSafeDisplayUrl(tile.url) || 'Enlace';

  return (
    <div
      style={{ backgroundColor: tile.color }}
      className={`group relative flex h-full w-full flex-col items-center justify-center overflow-hidden rounded-2xl p-2 text-white shadow-sm transition ${
        isDraggingOverlay
          ? 'scale-105 opacity-95 shadow-xl ring-2 ring-white/80'
          : 'hover:-translate-y-0.5 hover:shadow-md'
      }`}
    >
      {safeHref ? (
        <a
          href={safeHref}
          target="_blank"
          rel="noopener noreferrer"
          draggable={false}
          className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-white/90"
        >
          <FaviconImage tile={tile} />
          <span className="line-clamp-2 max-w-full px-1 text-xs font-semibold leading-tight drop-shadow-xs">
            {label}
          </span>
        </a>
      ) : (
        <div className="flex flex-col items-center justify-center gap-1.5 text-center">
          <FaviconImage tile={tile} />
          <span className="line-clamp-2 px-1 text-xs font-semibold leading-tight">
            {label}
          </span>
        </div>
      )}

      {!readOnly && onEdit && !isDraggingOverlay && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onEdit();
          }}
          aria-label={`Editar ${label}`}
          className="absolute top-1.5 right-1.5 flex h-7 w-7 items-center justify-center rounded-lg bg-black/35 text-white opacity-0 backdrop-blur-xs transition group-hover:opacity-100 hover:bg-black/55 focus:opacity-100"
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

function DraggableTile({
  tile,
  onEdit,
}: {
  tile: TileItem;
  onEdit: () => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: tile.id,
  });

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      className={`h-full w-full touch-none ${isDragging ? 'opacity-30' : ''}`}
      title="Arrastra para mover o intercambiar"
    >
      <TileVisual tile={tile} onEdit={onEdit} />
    </div>
  );
}

function DroppableCell({
  id,
  dark,
  children,
}: {
  id: string;
  dark: boolean;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });

  return (
    <div
      ref={setNodeRef}
      className={`relative aspect-square rounded-2xl transition ${
        isOver
          ? dark
            ? 'ring-2 ring-indigo-400 bg-white/15 scale-[1.02]'
            : 'ring-2 ring-indigo-500 bg-indigo-100/60 scale-[1.02]'
          : ''
      }`}
    >
      {children}
    </div>
  );
}

export function BoardGrid({
  board,
  readOnly = false,
  onAddTileAt,
  onEditTile,
  onMoveTile,
}: BoardGridProps) {
  const [activeTileId, setActiveTileId] = useState<string | null>(null);
  const theme = getThemeOption(board.theme);
  const dark = isDarkTheme(board.theme);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 180, tolerance: 6 },
    }),
  );

  const tileByCell = new Map<string, TileItem>();
  for (const tile of board.tiles) {
    tileByCell.set(`${tile.rowIndex}:${tile.colIndex}`, tile);
  }

  const activeTile = activeTileId
    ? board.tiles.find((t) => t.id === activeTileId) ?? null
    : null;

  function handleDragStart(event: DragStartEvent) {
    setActiveTileId(String(event.active.id));
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveTileId(null);
    if (!event.over || !onMoveTile) return;
    const coords = parseCellId(String(event.over.id));
    if (!coords) return;
    onMoveTile(String(event.active.id), coords.rowIndex, coords.colIndex);
  }

  const cells: Array<{ rowIndex: number; colIndex: number }> = [];
  for (let r = 0; r < board.rows; r += 1) {
    for (let c = 0; c < board.cols; c += 1) {
      cells.push({ rowIndex: r, colIndex: c });
    }
  }

  const gridStyle = {
    gridTemplateColumns: `repeat(${board.cols}, minmax(0, 1fr))`,
  };

  if (readOnly) {
    return (
      <div
        className={`overflow-x-auto rounded-3xl border border-slate-200/80 p-4 shadow-sm sm:p-6 ${theme.surfaceClass}`}
      >
        <div
          className="mx-auto grid min-w-[540px] gap-2.5 sm:gap-3"
          style={gridStyle}
        >
          {cells.map(({ rowIndex, colIndex }) => {
            const id = cellId(rowIndex, colIndex);
            const tile = tileByCell.get(`${rowIndex}:${colIndex}`);

            return (
              <div key={id} className="aspect-square">
                {tile ? (
                  <TileVisual tile={tile} readOnly />
                ) : (
                  <div
                    aria-hidden="true"
                    className={`h-full w-full rounded-2xl border border-dashed ${
                      dark
                        ? 'border-white/15 bg-white/5'
                        : 'border-slate-300/70 bg-white/35'
                    }`}
                  />
                )}
              </div>
            );
          })}
        </div>

        {board.tiles.length === 0 && (
          <p className={`mt-4 text-center text-sm ${dark ? 'text-slate-300' : 'text-slate-600'}`}>
            Este tablero aún no tiene enlaces.
          </p>
        )}
      </div>
    );
  }

  return (
    <DndContext
      sensors={sensors}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setActiveTileId(null)}
    >
      <div
        className={`overflow-x-auto rounded-3xl border border-slate-200/80 p-4 shadow-sm sm:p-6 ${theme.surfaceClass}`}
      >
        <div
          className="mx-auto grid min-w-[540px] gap-2.5 sm:gap-3"
          style={gridStyle}
        >
          {cells.map(({ rowIndex, colIndex }) => {
            const id = cellId(rowIndex, colIndex);
            const tile = tileByCell.get(`${rowIndex}:${colIndex}`);

            return (
              <DroppableCell key={id} id={id} dark={dark}>
                {tile ? (
                  <DraggableTile
                    tile={tile}
                    onEdit={() => onEditTile?.(tile)}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => onAddTileAt?.(rowIndex, colIndex)}
                    aria-label={`Añadir enlace en fila ${rowIndex + 1}, columna ${colIndex + 1}`}
                    className={`group flex h-full w-full items-center justify-center rounded-2xl border border-dashed transition ${
                      dark
                        ? 'border-white/15 bg-white/5 text-white/30 hover:border-white/40 hover:bg-white/10 hover:text-white/90'
                        : 'border-slate-300/80 bg-white/45 text-slate-400/70 hover:border-indigo-400 hover:bg-white/90 hover:text-indigo-600'
                    }`}
                  >
                    <Plus className="h-5 w-5 opacity-60 transition group-hover:scale-110 group-hover:opacity-100" />
                  </button>
                )}
              </DroppableCell>
            );
          })}
        </div>
      </div>

      <DragOverlay>
        {activeTile ? (
          <div className="h-24 w-24">
            <TileVisual tile={activeTile} isDraggingOverlay />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
