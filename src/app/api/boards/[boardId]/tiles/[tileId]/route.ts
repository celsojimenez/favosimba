import { NextResponse } from 'next/server';
import { getDatabase } from '@/db';
import { deleteTile, updateTile } from '@/lib/boardService';
import {
  checkIpRateLimit,
  handleApiError,
  readJsonBody,
  requireUserSession,
} from '@/lib/http';
import { updateTileBodySchema } from '@/lib/validation';

type RouteContext = { params: Promise<{ boardId: string; tileId: string }> };

export async function PATCH(req: Request, ctx: RouteContext) {
  const limited = checkIpRateLimit(req);
  if (limited) return limited;

  const auth = requireUserSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { boardId, tileId } = await ctx.params;
    const raw = await readJsonBody(req);
    const body = updateTileBodySchema.parse(raw);
    const handle = await getDatabase();
    const tile = await updateTile(handle, auth.userId, boardId, tileId, body);
    return NextResponse.json({ tile });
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
    const { boardId, tileId } = await ctx.params;
    const handle = await getDatabase();
    await deleteTile(handle, auth.userId, boardId, tileId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
