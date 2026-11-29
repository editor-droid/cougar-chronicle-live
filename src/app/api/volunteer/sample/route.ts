import { NextResponse } from 'next/server';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import {
  authSecret,
  loadSealedSample,
  openSample,
  readSampleTicket,
  volunteerSampleKeyBytes,
} from '@/lib/volunteer-sample';

export const runtime = 'nodejs';

/** Staff link from the application email. The ticket expires; the object is ciphertext. */
export async function GET(request: Request) {
  const ip = getClientIp(request);
  const { success } = rateLimit(`vol-sample:${ip}`, 60, 15 * 60 * 1000);
  if (!success) {
    return NextResponse.json({ error: 'Too many requests.' }, { status: 429 });
  }

  const token = new URL(request.url).searchParams.get('token') || '';
  let secret: string;
  try {
    secret = authSecret();
  } catch {
    return NextResponse.json({ error: 'Not available' }, { status: 500 });
  }
  const ticket = readSampleTicket(token, secret);
  if (!ticket) {
    return NextResponse.json({ error: 'This writing sample link has expired.' }, { status: 404 });
  }

  try {
    const sealed = await loadSealedSample(ticket.id);
    if (!sealed) {
      return NextResponse.json({ error: 'This writing sample link has expired.' }, { status: 404 });
    }
    const pdf = openSample(sealed, volunteerSampleKeyBytes(secret));
    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${ticket.name}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    console.error('Volunteer sample read failed', error instanceof Error ? error.name : 'error');
    return NextResponse.json({ error: 'This writing sample link has expired.' }, { status: 404 });
  }
}
