import { NextResponse } from 'next/server';
import { getDatabase } from '@/db';
import { getAuthStatus } from '@/lib/authService';
import { getSessionFromRequest } from '@/lib/session';

export async function GET(req: Request) {
  const session = getSessionFromRequest(req);
  const handle = await getDatabase();
  const status = await getAuthStatus(handle, session);
  return NextResponse.json(status);
}
