import { NextResponse } from 'next/server';
import { getDatabase } from '@/db';
import { getPublicBoardBySlug } from '@/lib/boardService';
import { checkIpRateLimit } from '@/lib/http';

type RouteContext = { params: Promise<{ shareSlug: string }> };

export async function GET(req: Request, ctx: RouteContext) {
  const limited = checkIpRateLimit(req);
  if (limited) return limited;

  const { shareSlug } = await ctx.params;
  const handle = await getDatabase();
  const board = await getPublicBoardBySlug(handle, shareSlug);

  if (!board) {
    return NextResponse.json(
      { error: 'NOT_FOUND', message: 'Este tablero no existe o no es público.' },
      { status: 404 },
    );
  }

  return NextResponse.json({ board });
}
