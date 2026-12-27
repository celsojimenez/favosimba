'use client';

import { useEffect, useState } from 'react';

export interface ActiveReservation {
  reservationId: string;
  username: string;
  word: string;
  seqNumber: number;
  pin?: string; // Solo disponible tras reserve/swap-word (nunca persistido en BD en plano)
  expiresAt: number;
}

interface RegisterCardProps {
  reservation: ActiveReservation;
  busy: boolean;
  onSwapWord: () => void;
  onConsolidateDemo: () => void;
  onClose: () => void;
}

function formatRemaining(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function RegisterCard({
  reservation,
  busy,
  onSwapWord,
  onConsolidateDemo,
  onClose,
}: RegisterCardProps) {
  const [copied, setCopied] = useState(false);
  const [remainingMs, setRemainingMs] = useState(() =>
    Math.max(0, reservation.expiresAt - Date.now()),
  );

  useEffect(() => {
    setRemainingMs(Math.max(0, reservation.expiresAt - Date.now()));
    const timer = setInterval(() => {
      setRemainingMs(Math.max(0, reservation.expiresAt - Date.now()));
    }, 1000);
    return () => clearInterval(timer);
  }, [reservation.expiresAt]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const expired = remainingMs <= 0;

  async function handleCopy() {
    const text = reservation.pin
      ? `Usuario: ${reservation.username}\nPIN: ${reservation.pin}`
      : `Usuario: ${reservation.username}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="register-card-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200">
              {expired
                ? 'Reserva expirada'
                : `Reserva temporal · ${formatRemaining(remainingMs)}`}
            </span>
            <h2
              id="register-card-title"
              className="mt-2 text-xl font-bold text-slate-900"
            >
              Tu usuario y PIN
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            ✕
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
              Usuario
            </p>
            <p className="mt-1 break-all font-mono text-2xl font-bold text-slate-900">
              {reservation.username}
            </p>
          </div>
          <div className="rounded-xl border border-emerald-100 bg-emerald-50/70 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
              PIN (4 dígitos)
            </p>
            <p className="mt-1 font-mono text-2xl font-bold tracking-[0.25em] text-slate-900">
              {reservation.pin ?? '••••'}
            </p>
          </div>
        </div>

        {!reservation.pin && (
          <p className="mt-3 text-xs text-slate-500">
            Por seguridad, el PIN solo se muestra al crear o cambiar la palabra. Si
            no lo apuntaste, pulsa «Cambiar palabra» para obtener uno nuevo.
          </p>
        )}

        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <strong>Importante:</strong> como no pedimos correo ni datos personales,{' '}
          <strong>no hay recuperación por email</strong>. Guarda o copia tu usuario
          y PIN. Si no guardas ningún tablero antes de que termine el contador, el
          usuario se libera automáticamente.
        </div>

        <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={handleCopy}
            disabled={expired}
            className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
          >
            {copied ? '¡Copiado!' : 'Copiar usuario y PIN'}
          </button>
          <button
            type="button"
            onClick={onSwapWord}
            disabled={busy}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50"
          >
            {busy ? 'Cambiando...' : 'Cambiar palabra'}
          </button>
        </div>

        <button
          type="button"
          onClick={onConsolidateDemo}
          disabled={busy || expired}
          className="mt-3 w-full rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-900 transition hover:bg-emerald-100 disabled:opacity-50"
        >
          Guardar mi tablero y confirmar cuenta
        </button>
      </div>
    </div>
  );
}
