import { NextResponse } from 'next/server';
import { getDatabase } from '@/db';
import { createBoard, listUserBoards } from '@/lib/boardService';
import {
  checkIpRateLimit,
  handleApiError,
  readJsonBody,
  requireUserSession,
} from '@/lib/http';
import { createBoardBodySchema } from '@/lib/validation';

export async function GET(req: Request) {
  const limited = checkIpRateLimit(req);
  if (limited) return limited;

  const auth = requireUserSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const handle = await getDatabase();
    const boards = await listUserBoards(handle, auth.userId);
    return NextResponse.json({ boards });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  const limited = checkIpRateLimit(req);
  if (limited) return limited;

  const auth = requireUserSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const raw = await readJsonBody(req);
    const body = createBoardBodySchema.parse(raw);
    const handle = await getDatabase();
    const board = await createBoard(handle, auth.userId, body);
    return NextResponse.json({ board }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
