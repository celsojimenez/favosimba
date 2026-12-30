import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createDatabaseHandle,
  execSql,
  queryOne,
  type DatabaseHandle,
} from '@/db';
import {
  AuthServiceError,
  consolidateReservation,
  expireStaleReservations,
  loginWithPin,
  reserveUsername,
  swapReservationWord,
} from '@/lib/authService';
import { verifyPin } from '@/lib/pin';
import { consolidateBodySchema } from '@/lib/validation';

describe('Reservas temporales TTL, limpieza de PIN y reciclaje de username', () => {
  let handle: DatabaseHandle;

  beforeEach(async () => {
    handle = await createDatabaseHandle(':memory:');
  });

  afterEach(() => {
    handle.client.close();
  });

  it('libera un username al expirar el TTL limpiando pin_hash y draft_session_id, y lo recicla con PIN nuevo', async () => {
    const t0 = 1_700_000_000_000;
    const ttlMs = 30 * 60 * 1000;

    const first = await reserveUsername(handle, {
      word: 'zorro',
      now: t0,
      ttlMs,
      bcryptCost: 4,
    });

    expect(first.username).toBe('zorro1');
    expect(first.pin).toMatch(/^\d{4}$/);

    // No existe todavía en users (no se gasta usuario en reserva temporal)
    const usersBefore = await queryOne<{ count: number }>(
      handle.client,
      'SELECT COUNT(*) AS count FROM users',
    );
    expect(Number(usersBefore?.count)).toBe(0);

    // Simulamos paso del tiempo más allá del TTL de 30 min
    const afterTtl = t0 + ttlMs + 1;
    const expiredCount = await expireStaleReservations(handle.client, afterTtl);
    expect(expiredCount).toBe(1);

    const expiredRow = await queryOne<{
      status: string;
      pin_hash: string | null;
      draft_session_id: string | null;
      released_at: number | null;
    }>(
      handle.client,
      `SELECT status, pin_hash, draft_session_id, released_at
       FROM username_reservations WHERE id = ?`,
      [first.reservationId],
    );

    expect(expiredRow?.status).toBe('EXPIRED');
    expect(expiredRow?.pin_hash).toBeNull();
    expect(expiredRow?.draft_session_id).toBeNull();
    expect(Number(expiredRow?.released_at)).toBe(afterTtl);

    // La reserva expirada no puede consolidarse
    await expect(
      consolidateReservation(handle, {
        reservationId: first.reservationId,
        board: {
          title: 'Tablero tardío',
          theme: 'default',
          cols: 7,
          rows: 5,
          isPublic: false,
          tiles: [],
        },
        now: afterTtl,
      }),
    ).rejects.toThrow(AuthServiceError);

    // El siguiente alumno recibe zorro1 reciclado con sesión limpia y nuevo hash
    const second = await reserveUsername(handle, {
      word: 'zorro',
      now: afterTtl + 1000,
      ttlMs,
      bcryptCost: 4,
    });

    expect(second.username).toBe('zorro1');
    expect(second.recycled).toBe(true);
    expect(second.reservationId).not.toBe(first.reservationId);
    expect(second.draftSessionId).not.toBe(first.draftSessionId);

    const secondRow = await queryOne<{ pin_hash: string }>(
      handle.client,
      'SELECT pin_hash FROM username_reservations WHERE id = ?',
      [second.reservationId],
    );
    expect(await verifyPin(second.pin, secondRow!.pin_hash)).toBe(true);
  });

  it('Cambiar palabra libera la reserva anterior limpiando pin_hash y asigna una distinta', async () => {
    const first = await reserveUsername(handle, {
      word: 'buho',
      bcryptCost: 4,
    });

    const swapped = await swapReservationWord(handle, {
      currentReservationId: first.reservationId,
      currentDraftSessionId: first.draftSessionId,
      bcryptCost: 4,
    });

    expect(swapped.word).not.toBe('buho');
    expect(swapped.draftSessionId).toBe(first.draftSessionId);

    const prevRow = await queryOne<{
      status: string;
      pin_hash: string | null;
      draft_session_id: string | null;
    }>(
      handle.client,
      `SELECT status, pin_hash, draft_session_id
       FROM username_reservations WHERE id = ?`,
      [first.reservationId],
    );

    expect(prevRow?.status).toBe('EXPIRED');
    expect(prevRow?.pin_hash).toBeNull();
    expect(prevRow?.draft_session_id).toBeNull();
  });

  it('exige un tablero válido para consolidar y promueve reserva -> users + boards + tiles', async () => {
    // Sin tablero, Zod rechaza consolidar
    expect(consolidateBodySchema.safeParse({}).success).toBe(false);

    const reservation = await reserveUsername(handle, {
      word: 'erizo',
      bcryptCost: 4,
    });

    const consolidated = await consolidateReservation(handle, {
      reservationId: reservation.reservationId,
      draftSessionId: reservation.draftSessionId,
      board: {
        title: 'Mi tablero de Física',
        theme: 'ocean',
        cols: 7,
        rows: 5,
        isPublic: true,
        tiles: [
          {
            title: 'Wikipedia',
            url: 'https://es.wikipedia.org',
            iconType: 'favicon',
            iconValue: '',
            color: '#0f172a',
            rowIndex: 0,
            colIndex: 0,
            position: 0,
          },
        ],
      },
    });

    expect(consolidated.username).toBe('erizo1');
    expect(consolidated.tileCount).toBe(1);

    // La reserva queda CONFIRMED sin pin_hash ni draft_session_id
    const resRow = await queryOne<{
      status: string;
      pin_hash: string | null;
      draft_session_id: string | null;
    }>(
      handle.client,
      `SELECT status, pin_hash, draft_session_id
       FROM username_reservations WHERE id = ?`,
      [reservation.reservationId],
    );
    expect(resRow?.status).toBe('CONFIRMED');
    expect(resRow?.pin_hash).toBeNull();
    expect(resRow?.draft_session_id).toBeNull();

    // Se puede iniciar sesión con el usuario consolidado y su PIN exacto
    const logged = await loginWithPin(handle, {
      username: 'ERIZO1',
      pin: reservation.pin,
    });
    expect(logged.userId).toBe(consolidated.userId);
  });

  it('la BD impide conservar pin_hash en una fila EXPIRED mediante CHECK', async () => {
    await expect(
      execSql(
        handle.client,
        `INSERT INTO username_reservations
         (id, username, word, seq_number, pin_hash, draft_session_id, status, expires_at, released_at, created_at)
         VALUES ('bad', 'ancla1', 'ancla', 1, 'hash-filtrado', NULL, 'EXPIRED', 1000, 1000, 900)`,
      ),
    ).rejects.toThrow();
  });
});
