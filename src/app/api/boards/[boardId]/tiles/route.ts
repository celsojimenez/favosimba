import { NextResponse } from 'next/server';
import { getDatabase } from '@/db';
import { addTile } from '@/lib/boardService';
import {
  checkIpRateLimit,
  handleApiError,
  readJsonBody,
  requireUserSession,
} from '@/lib/http';
import { addTileBodySchema } from '@/lib/validation';

type RouteContext = { params: Promise<{ boardId: string }> };

export async function POST(req: Request, ctx: RouteContext) {
  const limited = checkIpRateLimit(req);
  if (limited) return limited;

  const auth = requireUserSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { boardId } = await ctx.params;
    const raw = await readJsonBody(req);
    const body = addTileBodySchema.parse(raw);
    const handle = await getDatabase();
    const tile = await addTile(handle, auth.userId, boardId, body);
    return NextResponse.json({ tile }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
