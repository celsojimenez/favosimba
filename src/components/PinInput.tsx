'use client';

interface PinInputProps {
  id: string;
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
}

/**
 * Input de PIN que SIEMPRE conserva los ceros a la izquierda (p. ej. "0007").
 * Usa type="text" + inputMode="numeric" + maxLength={4} (prohibido type="number").
 */
export function PinInput({
  id,
  value,
  onChange,
  disabled = false,
  autoFocus = false,
}: PinInputProps) {
  return (
    <input
      id={id}
      name="pin"
      type="text"
      inputMode="numeric"
      pattern="\d{4}"
      maxLength={4}
      autoComplete="off"
      autoFocus={autoFocus}
      disabled={disabled}
      placeholder="0000"
      value={value}
      onChange={(e) => {
        const digitsOnly = e.target.value.replace(/\D/g, '').slice(0, 4);
        onChange(digitsOnly);
      }}
      className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-center font-mono text-2xl font-semibold tracking-[0.45em] text-slate-900 placeholder:text-slate-300 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60"
    />
  );
}
