import { NextResponse } from 'next/server';
import { getDatabase } from '@/db';
import { expireStaleReservations } from '@/lib/authService';

export async function GET() {
  const handle = getDatabase();
  const expiredCleaned = expireStaleReservations(handle.sqlite);
  return NextResponse.json({
    ok: true,
    timestamp: Date.now(),
    expiredCleaned,
  });
}
