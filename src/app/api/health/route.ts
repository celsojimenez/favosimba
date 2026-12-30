import { NextResponse } from 'next/server';
import { getDatabase } from '@/db';
import { expireStaleReservations } from '@/lib/authService';

export async function GET() {
  const handle = await getDatabase();
  const expiredCleaned = await expireStaleReservations(handle.client);
  return NextResponse.json({
    ok: true,
    timestamp: Date.now(),
    expiredCleaned,
  });
}
