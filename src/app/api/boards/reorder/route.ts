import { NextResponse } from 'next/server';
import { getDatabase } from '@/db';
import { reorderBoards } from '@/lib/boardService';
import {
  checkIpRateLimit,
  handleApiError,
  readJsonBody,
  requireUserSession,
} from '@/lib/http';
import { reorderBoardsBodySchema } from '@/lib/validation';

export async function POST(req: Request) {
  const limited = checkIpRateLimit(req);
  if (limited) return limited;

  const auth = requireUserSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const raw = await readJsonBody(req);
    const body = reorderBoardsBodySchema.parse(raw);
    const handle = await getDatabase();
    const boards = await reorderBoards(handle, auth.userId, body.orderedIds);
    return NextResponse.json({ boards });
  } catch (err) {
    return handleApiError(err);
  }
}
