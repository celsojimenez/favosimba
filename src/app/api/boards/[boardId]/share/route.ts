import { NextResponse } from 'next/server';
import { getDatabase } from '@/db';
import { updateBoardShare } from '@/lib/boardService';
import {
  checkIpRateLimit,
  handleApiError,
  readJsonBody,
  requireUserSession,
} from '@/lib/http';
import { shareBoardBodySchema } from '@/lib/validation';

type RouteContext = { params: Promise<{ boardId: string }> };

export async function POST(req: Request, ctx: RouteContext) {
  const limited = checkIpRateLimit(req);
  if (limited) return limited;

  const auth = requireUserSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { boardId } = await ctx.params;
    const raw = await readJsonBody(req);
    const body = shareBoardBodySchema.parse(raw);
    const handle = await getDatabase();
    const board = await updateBoardShare(handle, auth.userId, boardId, body);
    return NextResponse.json({
      board,
      sharePath: `/s/${board.shareSlug}`,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
