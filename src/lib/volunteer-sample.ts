import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

/** Matches the volunteer form's client-side cap. */
export const VOLUNTEER_SAMPLE_MAX_BYTES = 12 * 1024 * 1024;
export const VOLUNTEER_SAMPLE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const PDF_TYPES = new Set(['application/pdf', 'application/x-pdf']);

export function isPdfContentType(contentType: string): boolean {
  const type = contentType.toLowerCase().split(';')[0].trim();
  return type === '' || PDF_TYPES.has(type);
}

/** PDF files start with %PDF. A .pdf name or a declared type is not enough. */
export function isPdfBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46
  );
}

export function safePdfDownloadName(name: string): string {
  const base = name.split(/[/\\]/).pop() || 'writing-sample.pdf';
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_').slice(0, 80);
  const stem = cleaned.replace(/\.pdf$/i, '') || 'writing-sample';
  return `${stem}.pdf`;
}

export function volunteerSampleKeyBytes(secret: string): Buffer {
  return createHash('sha256').update(`cougar-chronicle-volunteer-sample-v1:${secret}`).digest();
}

export function authSecret(): string {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || '';
  if (secret.length < 16) {
    throw new Error('Auth secret is not configured');
  }
  return secret;
}

export function sealSample(plain: Uint8Array, key: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ciphertext]);
}

export function openSample(blob: Uint8Array, key: Buffer): Buffer {
  if (blob.length < 28) throw new Error('short sample');
  const iv = blob.subarray(0, 12);
  const tag = blob.subarray(12, 28);
  const data = blob.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]);
}

export type SampleTicket = { id: string; exp: number; name: string };

export function signSampleTicket(ticket: SampleTicket, secret: string): string {
  const body = Buffer.from(JSON.stringify(ticket)).toString('base64url');
  const sig = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function readSampleTicket(token: string, secret: string, now = Date.now()): SampleTicket | null {
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!body || !sig) return null;
  const expected = createHmac('sha256', secret).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  let parsed: SampleTicket;
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SampleTicket;
  } catch {
    return null;
  }
  if (!parsed || typeof parsed.id !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(parsed.id)) return null;
  if (typeof parsed.exp !== 'number' || !Number.isFinite(parsed.exp) || parsed.exp < now) return null;
  if (typeof parsed.name !== 'string') return null;
  return { id: parsed.id, exp: parsed.exp, name: safePdfDownloadName(parsed.name) };
}

export function sampleObjectKey(id: string): string {
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(id)) throw new Error('bad sample id');
  return `applications/${id}.bin`;
}

function r2Client(): S3Client {
  return new S3Client({
    region: 'auto',
    endpoint: `https://${process.env.CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: process.env.CLOUDFLARE_ACCESS_KEY_ID || '',
      secretAccessKey: process.env.CLOUDFLARE_SECRET_ACCESS_KEY || '',
    },
  });
}

export async function storeSealedSample(id: string, sealed: Buffer): Promise<void> {
  const bucket = process.env.CLOUDFLARE_BUCKET_NAME;
  if (!bucket) throw new Error('Storage is not configured');
  await r2Client().send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: sampleObjectKey(id),
      Body: sealed,
      ContentType: 'application/octet-stream',
    }),
  );
}

export async function loadSealedSample(id: string): Promise<Buffer | null> {
  const bucket = process.env.CLOUDFLARE_BUCKET_NAME;
  if (!bucket) throw new Error('Storage is not configured');
  try {
    const obj = await r2Client().send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: sampleObjectKey(id),
      }),
    );
    if (!obj.Body) return null;
    return Buffer.from(await obj.Body.transformToByteArray());
  } catch {
    return null;
  }
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
