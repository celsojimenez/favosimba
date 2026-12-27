import { NextResponse } from 'next/server';
import { getDatabase } from '@/db';
import { consolidateReservation } from '@/lib/authService';
import { checkIpRateLimit, handleApiError, readJsonBody } from '@/lib/http';
import {
  clearSessionCookie,
  createSessionToken,
  getSessionFromRequest,
  setSessionCookie,
} from '@/lib/session';
import { consolidateBodySchema } from '@/lib/validation';

const USER_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export async function POST(req: Request) {
  const limited = checkIpRateLimit(req);
  if (limited) return limited;

  try {
    const session = getSessionFromRequest(req);
    if (!session || session.kind !== 'reservation') {
      return NextResponse.json(
        {
          error: 'RESERVATION_REQUIRED',
          message:
            'Primero pulsa «Crear usuario» para reservar un nombre de usuario antes de guardar.',
        },
        { status: 401 },
      );
    }

    const raw = await readJsonBody(req);
    const body = consolidateBodySchema.parse(raw);
    const handle = getDatabase();

    const result = consolidateReservation(handle, {
      reservationId: session.sub,
      draftSessionId: session.draftSessionId,
      board: body.board,
    });

    const token = createSessionToken(
      {
        kind: 'user',
        sub: result.userId,
      },
      USER_SESSION_TTL_MS,
    );

    const res = NextResponse.json(result, { status: 201 });
    setSessionCookie(res, token, Math.ceil(USER_SESSION_TTL_MS / 1000));
    return res;
  } catch (err) {
    const res = handleApiError(err);
    // Si la reserva caducó, limpiamos la cookie de reserva manteniendo el borrador local
    if (res.status === 410 || res.status === 404) {
      clearSessionCookie(res);
    }
    return res;
  }
}
