import { NextResponse } from 'next/server';
import { getDatabase } from '@/db';
import { reserveUsername } from '@/lib/authService';
import { getReservationTtlMs } from '@/lib/env';
import { checkIpRateLimit, handleApiError, readJsonBody } from '@/lib/http';
import {
  createSessionToken,
  getSessionFromRequest,
  setSessionCookie,
} from '@/lib/session';
import { reserveBodySchema } from '@/lib/validation';

export async function POST(req: Request) {
  const limited = checkIpRateLimit(req);
  if (limited) return limited;

  try {
    const raw = await readJsonBody(req).catch(() => ({}));
    const body = reserveBodySchema.parse(raw);
    const currentSession = getSessionFromRequest(req);
    const handle = await getDatabase();
    const ttlMs = getReservationTtlMs();

    const result = await reserveUsername(handle, {
      word: body.word,
      draftSessionId:
        body.draftSessionId ??
        (currentSession?.kind === 'reservation'
          ? currentSession.draftSessionId
          : undefined),
      previousReservationId:
        currentSession?.kind === 'reservation' ? currentSession.sub : undefined,
      ttlMs,
    });

    const token = createSessionToken(
      {
        kind: 'reservation',
        sub: result.reservationId,
        draftSessionId: result.draftSessionId,
      },
      ttlMs,
    );

    const res = NextResponse.json(
      {
        reservationId: result.reservationId,
        username: result.username,
        word: result.word,
        seqNumber: result.seqNumber,
        pin: result.pin, // String exacto de 4 dígitos (se devuelve una sola vez)
        expiresAt: result.expiresAt,
        recycled: result.recycled,
      },
      { status: 201 },
    );

    setSessionCookie(res, token, Math.ceil(ttlMs / 1000));
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
