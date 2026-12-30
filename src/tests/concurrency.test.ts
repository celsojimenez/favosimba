import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createDatabaseHandle,
  execSql,
  queryOne,
  type DatabaseHandle,
} from '@/db';
import {
  consolidateReservation,
  reserveUsername,
} from '@/lib/authService';

describe('Asignación concurrente sin colisiones', () => {
  let handle: DatabaseHandle;

  beforeEach(async () => {
    handle = await createDatabaseHandle(':memory:');
  });

  afterEach(() => {
    handle.client.close();
  });

  it('asigna 30 usernames únicos y secuenciales ante reservas simultáneas sobre la misma palabra', async () => {
    const count = 30;
    const results = await Promise.all(
      Array.from({ length: count }, () =>
        reserveUsername(handle, {
          word: 'brujula',
          bcryptCost: 4,
        }),
      ),
    );

    const usernames = results.map((r) => r.username);
    expect(new Set(usernames).size).toBe(count);

    const seqNumbers = results.map((r) => r.seqNumber).sort((a, b) => a - b);
    expect(seqNumbers).toEqual(Array.from({ length: count }, (_, i) => i + 1));

    const counter = await queryOne<{ last_number: number }>(
      handle.client,
      'SELECT last_number FROM word_counters WHERE word = ?',
      ['brujula'],
    );
    expect(Number(counter?.last_number)).toBe(count);
  });

  it('no reutiliza un username ya consolidado en users aunque el contador vaya por detrás', async () => {
    const res1 = await reserveUsername(handle, {
      word: 'piano',
      bcryptCost: 4,
    });
    expect(res1.username).toBe('piano1');

    await consolidateReservation(handle, {
      reservationId: res1.reservationId,
      board: {
        title: 'Música',
        theme: 'default',
        cols: 7,
        rows: 5,
        isPublic: false,
        tiles: [],
      },
    });

    // Simulamos desincronización manual del contador
    await execSql(
      handle.client,
      'UPDATE word_counters SET last_number = 0 WHERE word = ?',
      ['piano'],
    );

    const res2 = await reserveUsername(handle, {
      word: 'piano',
      bcryptCost: 4,
    });
    expect(res2.username).toBe('piano2');
  });

  it('rechaza dos reservas ACTIVAS simultáneas con el mismo username a nivel de índice único', async () => {
    const now = Date.now();
    await execSql(
      handle.client,
      `INSERT INTO username_reservations
       (id, username, word, seq_number, pin_hash, draft_session_id, status, expires_at, released_at, created_at)
       VALUES ('r1', 'tambor1', 'tambor', 1, 'hash1', 'd1', 'RESERVED', ?, NULL, ?)`,
      [now + 60_000, now],
    );

    await expect(
      execSql(
        handle.client,
        `INSERT INTO username_reservations
         (id, username, word, seq_number, pin_hash, draft_session_id, status, expires_at, released_at, created_at)
         VALUES ('r2', 'tambor1', 'tambor', 1, 'hash2', 'd2', 'RESERVED', ?, NULL, ?)`,
        [now + 60_000, now],
      ),
    ).rejects.toThrow();
  });
});
