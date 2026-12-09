import { NextResponse } from 'next/server';
import { getBedStatuses } from '@/server/repositories';

export async function GET() {
  try {
    const beds = await getBedStatuses();
    return NextResponse.json({ beds });
  } catch (error) {
    console.error('[API /api/bed-status] Database error:', error);
    return NextResponse.json(
      { error: 'Gagal memuat status ketersediaan tempat tidur dari database' },
      { status: 503 }
    );
  }
}
