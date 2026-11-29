import { randomBytes } from 'crypto';
import { NextResponse } from 'next/server';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import {
  VOLUNTEER_SAMPLE_MAX_BYTES,
  VOLUNTEER_SAMPLE_TTL_MS,
  authSecret,
  isPdfBytes,
  isPdfContentType,
  safePdfDownloadName,
  sealSample,
  signSampleTicket,
  storeSealedSample,
  volunteerSampleKeyBytes,
} from '@/lib/volunteer-sample';

export const runtime = 'nodejs';

/**
 * Public writing-sample upload for the volunteer form. No login.
 * The PDF is encrypted before it is stored. The response is a ticket, not a
 * CDN URL. Staff open it from the application email; see /api/volunteer/sample.
 */
export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const { success } = rateLimit(`vol-upload:${ip}`, 8, 15 * 60 * 1000);
    if (!success) {
      return NextResponse.json(
        { error: 'Too many uploads. Please try again later.' },
        { status: 429 },
      );
    }

    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Upload a PDF file.' }, { status: 400 });
    }
    if (!isPdfContentType(file.type || '')) {
      return NextResponse.json(
        { error: 'Only PDF files are allowed for writing samples.' },
        { status: 400 },
      );
    }
    if (file.size <= 0 || file.size > VOLUNTEER_SAMPLE_MAX_BYTES) {
      return NextResponse.json({ error: 'PDF must be under 12 MB.' }, { status: 400 });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.byteLength > VOLUNTEER_SAMPLE_MAX_BYTES || !isPdfBytes(bytes)) {
      return NextResponse.json(
        { error: 'Only PDF files are allowed for writing samples.' },
        { status: 400 },
      );
    }

    const secret = authSecret();
    const id = randomBytes(32).toString('base64url');
    const sealed = sealSample(bytes, volunteerSampleKeyBytes(secret));
    await storeSealedSample(id, sealed);
    const token = signSampleTicket(
      {
        id,
        exp: Date.now() + VOLUNTEER_SAMPLE_TTL_MS,
        name: safePdfDownloadName(file.name || 'writing-sample.pdf'),
      },
      secret,
    );

    return NextResponse.json({ token });
  } catch (error) {
    console.error('Volunteer upload failed', error instanceof Error ? error.name : 'error');
    return NextResponse.json({ error: 'Upload failed' }, { status: 500 });
  }
}
