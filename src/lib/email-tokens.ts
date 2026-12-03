import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export type EmailTokenPurpose = 'prefs' | 'unsubscribe' | 'login';

/** Fallback link emailed from /email-preferences. */
export const PREFS_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Links printed in a subscriber email. They die sooner if tokenVersion changes. */
export const LONG_LINK_TTL_MS = 365 * 24 * 60 * 60 * 1000;
export const LOGIN_LINK_TTL_MS = 15 * 60 * 1000;

const SEP = '~';

type Payload = {
  p: EmailTokenPurpose;
  sid: string;
  v: number;
  eh: string;
  exp: number;
  n?: string;
};

export type VerifiedEmailToken = {
  ok: true;
  subscriberId: string;
  tokenVersion: number;
  emailHash: string;
  purpose: EmailTokenPurpose;
  expiresAt: number;
};

export type TokenFailure = 'secret' | 'malformed' | 'bad-signature' | 'expired' | 'purpose';

export function emailTokenSecret(): string | null {
  const secret = (process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || '').trim();
  return secret || null;
}

export function emailBindingHash(email: string): string {
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 32);
}

function signaturesMatch(actual: string, expected: string): boolean {
  const a = Buffer.from(actual);
  const b = Buffer.from(expected);
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function ttlFor(purpose: EmailTokenPurpose): number {
  return purpose === 'login' ? LOGIN_LINK_TTL_MS : LONG_LINK_TTL_MS;
}

/**
 * HMAC token. Null when the server secret is missing or the input cannot be signed.
 * The URL carries this string only — not a bare email or subscriber id.
 */
export function signEmailToken(input: {
  purpose: EmailTokenPurpose;
  subscriberId: string;
  tokenVersion: number;
  email: string;
  secret: string;
  now?: number;
  ttlMs?: number;
  nonce?: string;
}): string | null {
  const secret = input.secret.trim();
  const email = input.email.trim().toLowerCase();
  if (!secret || !email.includes('@')) return null;
  if ((input.purpose === 'prefs' || input.purpose === 'unsubscribe') && !input.subscriberId) return null;
  if (!Number.isInteger(input.tokenVersion) || input.tokenVersion < 0) return null;
  const now = input.now ?? Date.now();
  const ttl = input.ttlMs ?? ttlFor(input.purpose);
  if (!Number.isFinite(ttl) || ttl <= 0) return null;
  const payload: Payload = {
    p: input.purpose,
    sid: input.subscriberId,
    v: input.tokenVersion,
    eh: emailBindingHash(email),
    exp: now + ttl,
  };
  if (input.purpose === 'login') {
    payload.n = input.nonce || randomBytes(16).toString('base64url');
  }
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}${SEP}${sig}`;
}

export function verifyEmailToken(
  token: string,
  secret: string,
  purpose: EmailTokenPurpose,
  now = Date.now(),
): VerifiedEmailToken | { ok: false; reason: TokenFailure } {
  if (!secret || !secret.trim()) return { ok: false, reason: 'secret' };
  if (typeof token !== 'string' || token.length < 20 || token.length > 4000) {
    return { ok: false, reason: 'malformed' };
  }
  const parts = token.split(SEP);
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: 'malformed' };
  const [body, sig] = parts;
  const expected = createHmac('sha256', secret).update(body).digest('base64url');
  if (!signaturesMatch(sig, expected)) return { ok: false, reason: 'bad-signature' };
  let payload: Payload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Payload;
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (
    !payload ||
    (payload.p !== 'prefs' && payload.p !== 'unsubscribe' && payload.p !== 'login') ||
    typeof payload.sid !== 'string' ||
    typeof payload.eh !== 'string' ||
    typeof payload.exp !== 'number' ||
    typeof payload.v !== 'number' ||
    !Number.isInteger(payload.v)
  ) {
    return { ok: false, reason: 'malformed' };
  }
  if (payload.p === 'login' && (typeof payload.n !== 'string' || payload.n.length < 8)) {
    return { ok: false, reason: 'malformed' };
  }
  if ((payload.p === 'prefs' || payload.p === 'unsubscribe') && !payload.sid) {
    return { ok: false, reason: 'malformed' };
  }
  if (payload.exp <= now) return { ok: false, reason: 'expired' };
  if (payload.p !== purpose) return { ok: false, reason: 'purpose' };
  return {
    ok: true,
    subscriberId: payload.sid,
    tokenVersion: payload.v,
    emailHash: payload.eh,
    purpose: payload.p,
    expiresAt: payload.exp,
  };
}

export function emailHashMatches(email: string, expectedHash: string): boolean {
  return signaturesMatch(emailBindingHash(email), expectedHash);
}

/** Current row still matches the signed subscriber id, version, and email. */
export function subscriberBindingOk(
  subscriber: { id: string; email: string; tokenVersion: number },
  token: { subscriberId: string; tokenVersion: number; emailHash: string },
): boolean {
  if (subscriber.id !== token.subscriberId) return false;
  if (subscriber.tokenVersion !== token.tokenVersion) return false;
  return emailHashMatches(subscriber.email, token.emailHash);
}

export function preferencePageUrl(origin: string, token: string): string {
  return `${origin}/email-preferences?token=${encodeURIComponent(token)}`;
}

/** Resend contact properties for one subscriber. Null when the link cannot be signed. */
export function broadcastContactProperties(
  subscriber: { id: string; email: string; tokenVersion: number },
  origin: string,
  secret: string | null,
  now = Date.now(),
): { prefs_url: string; unsub_url: string } | null {
  if (!secret) return null;
  const shared = {
    subscriberId: subscriber.id,
    tokenVersion: subscriber.tokenVersion,
    email: subscriber.email,
    secret,
    now,
    ttlMs: LONG_LINK_TTL_MS,
  };
  const prefs = signEmailToken({ ...shared, purpose: 'prefs' });
  const unsub = signEmailToken({ ...shared, purpose: 'unsubscribe' });
  if (!prefs || !unsub) return null;
  return {
    prefs_url: preferencePageUrl(origin, prefs),
    unsub_url: preferencePageUrl(origin, unsub),
  };
}

export const BROADCAST_PROPERTY_KEYS = ['prefs_url', 'unsub_url'] as const;

export function contactPropertiesForSubscribers(
  subscribers: Array<{ id: string; email: string; tokenVersion: number }>,
  origin: string,
  secret: string | null = emailTokenSecret(),
): Map<string, { prefs_url: string; unsub_url: string }> {
  const map = new Map<string, { prefs_url: string; unsub_url: string }>();
  for (const subscriber of subscribers) {
    const properties = broadcastContactProperties(subscriber, origin, secret);
    const email = subscriber.email.trim().toLowerCase();
    if (properties && email) map.set(email, properties);
  }
  return map;
}
