import { NextResponse } from 'next/server';
import { getDatabase } from '@/db';
import { deleteBoard, getUserBoard, updateBoard } from '@/lib/boardService';
import {
  checkIpRateLimit,
  handleApiError,
  readJsonBody,
  requireUserSession,
} from '@/lib/http';
import { updateBoardBodySchema } from '@/lib/validation';

type RouteContext = { params: Promise<{ boardId: string }> };

export async function GET(req: Request, ctx: RouteContext) {
  const limited = checkIpRateLimit(req);
  if (limited) return limited;

  const auth = requireUserSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { boardId } = await ctx.params;
    const handle = getDatabase();
    const board = getUserBoard(handle, auth.userId, boardId);
    return NextResponse.json({ board });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request, ctx: RouteContext) {
  const limited = checkIpRateLimit(req);
  if (limited) return limited;

  const auth = requireUserSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { boardId } = await ctx.params;
    const raw = await readJsonBody(req);
    const body = updateBoardBodySchema.parse(raw);
    const handle = getDatabase();
    const board = updateBoard(handle, auth.userId, boardId, body);
    return NextResponse.json({ board });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request, ctx: RouteContext) {
  const limited = checkIpRateLimit(req);
  if (limited) return limited;

  const auth = requireUserSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { boardId } = await ctx.params;
    const handle = getDatabase();
    deleteBoard(handle, auth.userId, boardId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
