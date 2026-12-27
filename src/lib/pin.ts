import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { getBcryptCost } from './env';

/**
 * Tipo nominal que garantiza en compilación que el PIN siempre se maneja
 * como string exacto de 4 dígitos (nunca number/int), preservando ceros iniciales.
 */
export type Pin4 = string & { readonly __brand: 'Pin4' };

export const PIN_REGEX = /^\d{4}$/;

export const pinSchema = z
  .string({
    required_error: 'El PIN es obligatorio.',
    invalid_type_error: 'El PIN debe ser una cadena de 4 dígitos.',
  })
  .regex(PIN_REGEX, 'El PIN debe tener exactamente 4 dígitos (0000-9999).');

export function isValidPinString(value: unknown): value is Pin4 {
  return typeof value === 'string' && PIN_REGEX.test(value);
}

export function assertPin4(value: unknown): Pin4 {
  const parsed = pinSchema.parse(value);
  return parsed as Pin4;
}

/**
 * Genera un PIN aleatorio criptográfico de 4 dígitos (0000..9999) como string,
 * conservando siempre los ceros a la izquierda (p. ej. "0007", "0419").
 */
export function generatePin(): Pin4 {
  const raw = crypto.randomInt(0, 10_000);
  return raw.toString().padStart(4, '0') as Pin4;
}

export async function hashPin(
  pin: string,
  cost: number = getBcryptCost(),
): Promise<string> {
  const validPin = assertPin4(pin);
  return bcrypt.hash(validPin, cost);
}

export async function verifyPin(
  pin: string,
  pinHash: string,
): Promise<boolean> {
  if (!isValidPinString(pin)) {
    return false;
  }
  return bcrypt.compare(pin, pinHash);
}
