import { describe, expect, it } from 'vitest';
import {
  assertPin4,
  generatePin,
  hashPin,
  isValidPinString,
  pinSchema,
  verifyPin,
} from '@/lib/pin';
import { loginBodySchema } from '@/lib/validation';

describe('PIN de 4 dígitos (string con ceros a la izquierda)', () => {
  it('genera siempre strings de exactamente 4 dígitos numéricos', () => {
    for (let i = 0; i < 200; i += 1) {
      const pin = generatePin();
      expect(typeof pin).toBe('string');
      expect(pin).toHaveLength(4);
      expect(pin).toMatch(/^\d{4}$/);
    }
  });

  it('valida, hashea y verifica PINs con ceros a la izquierda sin perder ceros', async () => {
    const leadingZeroPins = ['0000', '0007', '0419', '0999', '9999'];

    for (const pin of leadingZeroPins) {
      expect(isValidPinString(pin)).toBe(true);
      expect(assertPin4(pin)).toBe(pin);

      const parsed = loginBodySchema.parse({ username: 'zorro1', pin });
      expect(parsed.pin).toBe(pin);
      expect(typeof parsed.pin).toBe('string');

      const hash = await hashPin(pin, 4);
      expect(hash).not.toBe(pin);
      expect(await verifyPin(pin, hash)).toBe(true);

      // Si se quita el cero inicial, debe fallar
      const stripped = String(Number.parseInt(pin, 10));
      if (stripped !== pin) {
        expect(await verifyPin(stripped, hash)).toBe(false);
        expect(isValidPinString(stripped)).toBe(false);
      }
    }
  });

  it('rechaza números/int, longitudes incorrectas, espacios y caracteres no numéricos', () => {
    const invalidValues: unknown[] = [
      0,
      7,
      419,
      1234,
      '7',
      '07',
      '419',
      '00007',
      '0007 ',
      ' 0007',
      'abcd',
      '12a4',
      '',
      null,
      undefined,
    ];

    for (const value of invalidValues) {
      expect(pinSchema.safeParse(value).success).toBe(false);
      expect(isValidPinString(value)).toBe(false);
    }
  });
});
