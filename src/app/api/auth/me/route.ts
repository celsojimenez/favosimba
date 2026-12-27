import { NextResponse } from 'next/server';
import { getDatabase } from '@/db';
import { getAuthStatus } from '@/lib/authService';
import { getSessionFromRequest } from '@/lib/session';

export async function GET(req: Request) {
  const session = getSessionFromRequest(req);
  const handle = getDatabase();
  const status = getAuthStatus(handle, session);
  return NextResponse.json(status);
}
