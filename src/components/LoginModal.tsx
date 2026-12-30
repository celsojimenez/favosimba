'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { PinInput } from './PinInput';

interface LoginModalProps {
  busy: boolean;
  error: string | null;
  hasDraft?: boolean;
  onSubmit: (username: string, pin: string) => void;
  onClose: () => void;
}

export function LoginModal({
  busy,
  error,
  hasDraft = false,
  onSubmit,
  onClose,
}: LoginModalProps) {
  const [username, setUsername] = useState('');
  const [pin, setPin] = useState('');

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const canSubmit = username.trim().length >= 2 && /^\d{4}$/.test(pin) && !busy;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    onSubmit(username.trim().toLowerCase(), pin);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="login-modal-title"
    >
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="login-modal-title"
              className="text-xl font-bold text-slate-900"
            >
              Iniciar sesión
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Introduce tu usuario y tu PIN de 4 dígitos.
            </p>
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

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {hasDraft && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2.5 text-xs text-indigo-900">
              Tu tablero borrador actual se conservará y se guardará como primer
              tablero junto a los que ya tengas en tu cuenta.
            </div>
          )}

          <div>
            <label
              htmlFor="login-username"
              className="block text-sm font-medium text-slate-700"
            >
              Usuario
            </label>
            <input
              id="login-username"
              name="username"
              type="text"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus
              disabled={busy}
              placeholder="zorro1"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 font-mono text-lg text-slate-900 placeholder:text-slate-300 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60"
            />
          </div>

          <div>
            <label
              htmlFor="login-pin"
              className="block text-sm font-medium text-slate-700"
            >
              PIN de 4 dígitos
            </label>
            <div className="mt-1.5">
              <PinInput
                id="login-pin"
                value={pin}
                onChange={setPin}
                disabled={busy}
              />
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={!canSubmit}
            className="w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? 'Entrando...' : 'Entrar'}
          </button>
        </form>
      </div>
    </div>
  );
}
