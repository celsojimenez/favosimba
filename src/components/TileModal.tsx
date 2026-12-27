'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Trash2, X } from 'lucide-react';
import {
  TILE_COLORS,
  isSafeHttpUrl,
  normalizeUrlInput,
  type TileItem,
} from '@/lib/boardShared';

const QUICK_EMOJIS = ['📚', '📐', '🧪', '🌍', '🎨', '🎵', '💻', '🧠', '📝', '⭐'];

interface TileModalProps {
  mode: 'create' | 'edit';
  initialTile?: TileItem;
  targetRow: number;
  targetCol: number;
  busy?: boolean;
  onSave: (data: {
    title: string;
    url: string;
    iconType: 'favicon' | 'emoji' | 'letter' | 'url';
    iconValue: string;
    color: string;
    rowIndex: number;
    colIndex: number;
  }) => void;
  onDelete?: () => void;
  onClose: () => void;
}

export function TileModal({
  mode,
  initialTile,
  targetRow,
  targetCol,
  busy = false,
  onSave,
  onDelete,
  onClose,
}: TileModalProps) {
  const [url, setUrl] = useState(initialTile?.url ?? '');
  const [title, setTitle] = useState(initialTile?.title ?? '');
  const [iconType, setIconType] = useState<'favicon' | 'emoji' | 'letter' | 'url'>(
    initialTile?.iconType ?? 'favicon',
  );
  const [iconValue, setIconValue] = useState(initialTile?.iconValue ?? '');
  const [color, setColor] = useState<string>(initialTile?.color ?? TILE_COLORS[0]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const normalized = normalizeUrlInput(url);
    if (!normalized || !isSafeHttpUrl(normalized)) {
      setError('Introduce una URL válida que empiece por http:// o https://.');
      return;
    }

    if (iconType === 'url' && !isSafeHttpUrl(iconValue.trim())) {
      setError('La URL del icono debe empezar por http:// o https://.');
      return;
    }

    setError(null);
    onSave({
      title: title.trim(),
      url: normalized,
      iconType,
      iconValue: iconType === 'favicon' ? '' : iconValue.trim(),
      color,
      rowIndex: initialTile?.rowIndex ?? targetRow,
      colIndex: initialTile?.colIndex ?? targetCol,
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tile-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="tile-modal-title" className="text-xl font-bold text-slate-900">
              {mode === 'create' ? 'Añadir enlace' : 'Editar enlace'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Posición: fila {(initialTile?.rowIndex ?? targetRow) + 1}, columna{' '}
              {(initialTile?.colIndex ?? targetCol) + 1}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="tile-url" className="block text-sm font-medium text-slate-700">
              Dirección web (URL)
            </label>
            <input
              id="tile-url"
              type="text"
              autoFocus
              required
              disabled={busy}
              placeholder="https://es.wikipedia.org"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                if (error) setError(null);
              }}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div>
            <label htmlFor="tile-title" className="block text-sm font-medium text-slate-700">
              Título <span className="font-normal text-slate-400">(opcional)</span>
            </label>
            <input
              id="tile-title"
              type="text"
              maxLength={80}
              disabled={busy}
              placeholder="Wikipedia"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div>
            <span className="block text-sm font-medium text-slate-700">Icono</span>
            <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(['favicon', 'emoji', 'letter', 'url'] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => {
                    setIconType(type);
                    if (error) setError(null);
                    if (type === 'emoji' && !iconValue) setIconValue('📚');
                    if (type === 'letter' && !iconValue) {
                      setIconValue((title || 'AB').slice(0, 2).toUpperCase());
                    }
                    if (type === 'url' && iconValue && !isSafeHttpUrl(iconValue)) {
                      setIconValue('');
                    }
                  }}
                  className={`rounded-xl border px-2.5 py-2 text-xs font-semibold transition ${
                    iconType === type
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {type === 'favicon'
                    ? 'Logo web'
                    : type === 'emoji'
                      ? 'Emoji'
                      : type === 'letter'
                        ? 'Iniciales'
                        : 'URL imagen'}
                </button>
              ))}
            </div>

            {iconType === 'emoji' && (
              <div className="mt-2.5 space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => setIconValue(emoji)}
                      className={`rounded-lg border px-2 py-1 text-lg transition ${
                        iconValue === emoji
                          ? 'border-indigo-500 bg-indigo-50'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  maxLength={4}
                  placeholder="O escribe un emoji"
                  value={iconValue}
                  onChange={(e) => setIconValue(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
            )}

            {iconType === 'letter' && (
              <input
                type="text"
                maxLength={2}
                placeholder="EJ"
                value={iconValue}
                onChange={(e) => setIconValue(e.target.value.toUpperCase().slice(0, 2))}
                className="mt-2.5 w-24 rounded-xl border border-slate-300 px-3 py-1.5 text-center font-mono text-sm font-bold uppercase"
              />
            )}

            {iconType === 'url' && (
              <div className="mt-2.5 flex items-center gap-2.5">
                <input
                  type="text"
                  maxLength={300}
                  placeholder="https://ejemplo.com/icono.png"
                  value={iconValue}
                  onChange={(e) => {
                    setIconValue(e.target.value);
                    if (error) setError(null);
                  }}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
                {isSafeHttpUrl(iconValue.trim()) && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={iconValue.trim()}
                    alt="Vista previa"
                    referrerPolicy="no-referrer"
                    className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 bg-white object-contain p-0.5"
                  />
                )}
              </div>
            )}
          </div>

          <div>
            <span className="block text-sm font-medium text-slate-700">Color</span>
            <div className="mt-2 flex flex-wrap gap-2">
              {TILE_COLORS.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  aria-label={`Color ${swatch}`}
                  onClick={() => setColor(swatch)}
                  style={{ backgroundColor: swatch }}
                  className={`h-8 w-8 rounded-full transition ${
                    color === swatch
                      ? 'ring-2 ring-slate-900 ring-offset-2'
                      : 'hover:scale-105'
                  }`}
                />
              ))}
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-2">
            {mode === 'edit' && onDelete ? (
              <button
                type="button"
                onClick={onDelete}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
                Borrar
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
              >
                {busy ? 'Guardando...' : mode === 'create' ? 'Añadir' : 'Guardar'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
