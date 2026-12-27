import { NextResponse } from 'next/server';
import { getDatabase } from '@/db';
import { loginWithPin } from '@/lib/authService';
import { checkIpRateLimit, handleApiError, readJsonBody } from '@/lib/http';
import { createSessionToken, setSessionCookie } from '@/lib/session';
import { loginBodySchema } from '@/lib/validation';

const USER_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export async function POST(req: Request) {
  const limited = checkIpRateLimit(req);
  if (limited) return limited;

  try {
    const raw = await readJsonBody(req);
    const body = loginBodySchema.parse(raw);
    const handle = getDatabase();

    const user = await loginWithPin(handle, {
      username: body.username,
      pin: body.pin,
    });

    const token = createSessionToken(
      {
        kind: 'user',
        sub: user.userId,
      },
      USER_SESSION_TTL_MS,
    );

    const res = NextResponse.json(user);
    setSessionCookie(res, token, Math.ceil(USER_SESSION_TTL_MS / 1000));
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
