import { NextResponse } from 'next/server';
import { getDatabase } from '@/db';
import { swapReservationWord } from '@/lib/authService';
import { getReservationTtlMs } from '@/lib/env';
import { checkIpRateLimit, handleApiError, readJsonBody } from '@/lib/http';
import {
  createSessionToken,
  getSessionFromRequest,
  setSessionCookie,
} from '@/lib/session';
import { swapWordBodySchema } from '@/lib/validation';

export async function POST(req: Request) {
  const limited = checkIpRateLimit(req);
  if (limited) return limited;

  try {
    const raw = await readJsonBody(req).catch(() => ({}));
    const body = swapWordBodySchema.parse(raw);
    const currentSession = getSessionFromRequest(req);
    const handle = await getDatabase();
    const ttlMs = getReservationTtlMs();

    const result = await swapReservationWord(handle, {
      currentReservationId:
        currentSession?.kind === 'reservation' ? currentSession.sub : undefined,
      currentDraftSessionId:
        currentSession?.kind === 'reservation'
          ? currentSession.draftSessionId
          : undefined,
      requestedWord: body.word,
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

    const res = NextResponse.json({
      reservationId: result.reservationId,
      username: result.username,
      word: result.word,
      seqNumber: result.seqNumber,
      pin: result.pin, // Nuevo PIN string de 4 dígitos
      expiresAt: result.expiresAt,
      recycled: result.recycled,
    });

    setSessionCookie(res, token, Math.ceil(ttlMs / 1000));
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
