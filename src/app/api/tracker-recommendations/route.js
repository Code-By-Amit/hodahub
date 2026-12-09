import { NextResponse } from 'next/server';
import { trackerShowcaseService } from '@/services/tracker-showcase.service';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const data = await trackerShowcaseService.getPublicShowcase();
    return NextResponse.json(data, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    console.error('Tracker recommendations error:', error);
    return NextResponse.json(
      { config: { isEnabled: false }, products: [] },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
