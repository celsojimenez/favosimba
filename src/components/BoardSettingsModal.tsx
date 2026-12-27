'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { BOARD_THEMES } from '@/lib/boardShared';

interface BoardSettingsModalProps {
  mode: 'create' | 'edit';
  initialTitle?: string;
  initialTheme?: string;
  initialCols?: number;
  initialRows?: number;
  minCols?: number;
  minRows?: number;
  busy?: boolean;
  onSave: (data: {
    title: string;
    theme: string;
    cols: number;
    rows: number;
  }) => void;
  onClose: () => void;
}

export function BoardSettingsModal({
  mode,
  initialTitle = '',
  initialTheme = 'ocean',
  initialCols = 7,
  initialRows = 5,
  minCols = 1,
  minRows = 1,
  busy = false,
  onSave,
  onClose,
}: BoardSettingsModalProps) {
  const [title, setTitle] = useState(initialTitle);
  const [theme, setTheme] = useState(initialTheme);
  const [cols, setCols] = useState(Math.max(initialCols, minCols));
  const [rows, setRows] = useState(Math.max(initialRows, minRows));
  const [sizeError, setSizeError] = useState<string | null>(null);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) return;
    if (cols < minCols || rows < minRows) {
      setSizeError(
        `No puedes reducir la cuadrícula por debajo de ${minCols}×${minRows} porque hay enlaces ocupando esas celdas.`,
      );
      return;
    }
    setSizeError(null);
    onSave({ title: cleanTitle, theme, cols, rows });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="board-settings-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <h2 id="board-settings-title" className="text-xl font-bold text-slate-900">
            {mode === 'create' ? 'Nuevo tablero' : 'Configurar tablero'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          <div>
            <label htmlFor="board-title" className="block text-sm font-medium text-slate-700">
              Nombre del tablero
            </label>
            <input
              id="board-title"
              type="text"
              autoFocus
              required
              maxLength={80}
              placeholder="Ej: Historia 3.º ESO"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div>
            <span className="block text-sm font-medium text-slate-700">Fondo</span>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {BOARD_THEMES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTheme(item.id)}
                  className={`flex flex-col items-center gap-1.5 rounded-xl border p-2 text-xs font-medium transition ${
                    theme === item.id
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-800'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className={`h-7 w-full rounded-lg border border-black/5 ${item.swatchClass}`} />
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="board-cols" className="block text-sm font-medium text-slate-700">
                  Columnas
                </label>
                <select
                  id="board-cols"
                  value={cols}
                  onChange={(e) => {
                    setCols(Number(e.target.value));
                    setSizeError(null);
                  }}
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {[4, 5, 6, 7, 8, 9, 10].map((n) => (
                    <option key={n} value={n} disabled={mode === 'edit' && n < minCols}>
                      {n} columnas{mode === 'edit' && n < minCols ? ' (ocupada)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="board-rows" className="block text-sm font-medium text-slate-700">
                  Filas
                </label>
                <select
                  id="board-rows"
                  value={rows}
                  onChange={(e) => {
                    setRows(Number(e.target.value));
                    setSizeError(null);
                  }}
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {[3, 4, 5, 6, 7, 8].map((n) => (
                    <option key={n} value={n} disabled={mode === 'edit' && n < minRows}>
                      {n} filas{mode === 'edit' && n < minRows ? ' (ocupada)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {mode === 'edit' && (minCols > 1 || minRows > 1) && (
              <p className="text-xs text-slate-500">
                Tamaño mínimo actual: <strong>{minCols}×{minRows}</strong> (mueve o borra enlaces para reducir más).
              </p>
            )}

            {sizeError && (
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {sizeError}
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy || !title.trim()}
              className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {busy ? 'Guardando...' : mode === 'create' ? 'Crear' : 'Guardar cambios'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
