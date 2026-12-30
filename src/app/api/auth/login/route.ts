import { NextResponse } from 'next/server';
import { getDatabase } from '@/db';
import { loginWithPin } from '@/lib/authService';
import { importDraftBoardAsFirst } from '@/lib/boardService';
import { checkIpRateLimit, handleApiError, readJsonBody } from '@/lib/http';
import {
  USER_SESSION_TTL_MS,
  createSessionToken,
  setSessionCookie,
} from '@/lib/session';
import { loginBodySchema } from '@/lib/validation';

export async function POST(req: Request) {
  const limited = checkIpRateLimit(req);
  if (limited) return limited;

  try {
    const raw = await readJsonBody(req);
    const body = loginBodySchema.parse(raw);
    const handle = await getDatabase();

    const user = await loginWithPin(handle, {
      username: body.username,
      pin: body.pin,
    });

    const importedBoard = body.draftBoard
      ? await importDraftBoardAsFirst(handle, user.userId, body.draftBoard)
      : null;

    const token = createSessionToken(
      {
        kind: 'user',
        sub: user.userId,
      },
      USER_SESSION_TTL_MS,
    );

    const res = NextResponse.json({
      ...user,
      importedBoardId: importedBoard?.id ?? null,
    });
    setSessionCookie(res, token, Math.ceil(USER_SESSION_TTL_MS / 1000));
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
