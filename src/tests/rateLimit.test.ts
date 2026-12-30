import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDatabaseHandle, queryOne, type DatabaseHandle } from '@/db';
import {
  AuthServiceError,
  consolidateReservation,
  loginWithPin,
  reserveUsername,
} from '@/lib/authService';
import {
  SlidingWindowRateLimiter,
  computeLoginBackoffMs,
} from '@/lib/rateLimit';

describe('Rate limit 60 req/min por IP y backoff suave por username', () => {
  let handle: DatabaseHandle;

  beforeEach(async () => {
    handle = await createDatabaseHandle(':memory:');
  });

  afterEach(() => {
    handle.client.close();
  });

  it('permite 60 peticiones por minuto desde la misma IP de aula y bloquea la 61.ª', () => {
    const limiter = new SlidingWindowRateLimiter(60, 60_000);
    const classroomIp = '83.45.12.10';
    const start = 1_700_000_000_000;

    for (let i = 0; i < 60; i += 1) {
      const res = limiter.check(classroomIp, start + i * 100);
      expect(res.allowed).toBe(true);
    }

    const blocked = limiter.check(classroomIp, start + 6_500);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);

    // Una IP distinta no se ve afectada
    expect(limiter.check('88.10.20.30', start + 6_500).allowed).toBe(true);

    // Tras pasar la ventana de 1 minuto vuelve a permitir
    expect(limiter.check(classroomIp, start + 60_001).allowed).toBe(true);
  });

  it('aplica backoff escalonado solo sobre la cuenta con fallos sin bloquear al resto de la clase', async () => {
    expect(computeLoginBackoffMs(4)).toBe(0);
    expect(computeLoginBackoffMs(5)).toBe(10_000);
    expect(computeLoginBackoffMs(6)).toBe(30_000);
    expect(computeLoginBackoffMs(7)).toBe(60_000);
    expect(computeLoginBackoffMs(12)).toBe(300_000);

    const r1 = await reserveUsername(handle, { word: 'zorro', bcryptCost: 4 });
    const r2 = await reserveUsername(handle, { word: 'zorro', bcryptCost: 4 });

    await consolidateReservation(handle, {
      reservationId: r1.reservationId,
      board: {
        title: 'Tablero 1',
        theme: 'default',
        cols: 7,
        rows: 5,
        isPublic: false,
        tiles: [],
      },
    });
    await consolidateReservation(handle, {
      reservationId: r2.reservationId,
      board: {
        title: 'Tablero 2',
        theme: 'default',
        cols: 7,
        rows: 5,
        isPublic: false,
        tiles: [],
      },
    });

    const wrongPin = r1.pin === '0000' ? '9999' : '0000';
    const t0 = 1_700_000_000_000;

    // 4 fallos: 401 sin bloqueo
    for (let i = 0; i < 4; i += 1) {
      await expect(
        loginWithPin(handle, { username: r1.username, pin: wrongPin, now: t0 }),
      ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', httpStatus: 401 });
    }

    // 5.º fallo: activa backoff (429) para zorro1
    await expect(
      loginWithPin(handle, { username: r1.username, pin: wrongPin, now: t0 }),
    ).rejects.toMatchObject({ code: 'ACCOUNT_LOCKED', httpStatus: 429 });

    // zorro2 sigue pudiendo iniciar sesión normalmente
    const otherUser = await loginWithPin(handle, {
      username: r2.username,
      pin: r2.pin,
      now: t0,
    });
    expect(otherUser.username).toBe(r2.username);

    // Incluso con el PIN correcto, zorro1 espera hasta que pase el backoff
    await expect(
      loginWithPin(handle, { username: r1.username, pin: r1.pin, now: t0 + 5_000 }),
    ).rejects.toBeInstanceOf(AuthServiceError);

    // Tras expirar los 10s, zorro1 entra y resetea el contador
    const unlocked = await loginWithPin(handle, {
      username: r1.username,
      pin: r1.pin,
      now: t0 + 10_001,
    });
    expect(unlocked.username).toBe(r1.username);

    const row = await queryOne<{
      failed_attempts: number;
      locked_until: number | null;
    }>(
      handle.client,
      'SELECT failed_attempts, locked_until FROM users WHERE username = ?',
      [r1.username],
    );
    expect(Number(row?.failed_attempts)).toBe(0);
    expect(row?.locked_until).toBeNull();
  });
});
