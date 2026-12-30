import { NextResponse } from 'next/server';
import { getDatabase } from '@/db';
import { duplicateBoard } from '@/lib/boardService';
import {
  checkIpRateLimit,
  handleApiError,
  requireUserSession,
} from '@/lib/http';

type RouteContext = { params: Promise<{ boardId: string }> };

export async function POST(req: Request, ctx: RouteContext) {
  const limited = checkIpRateLimit(req);
  if (limited) return limited;

  const auth = requireUserSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { boardId } = await ctx.params;
    const handle = await getDatabase();
    const board = await duplicateBoard(handle, auth.userId, boardId);
    return NextResponse.json({ board }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
