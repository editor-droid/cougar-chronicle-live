import prisma from '@/lib/prisma';
import {
  emailHashMatches,
  emailTokenSecret,
  verifyEmailToken,
} from '@/lib/email-tokens';
import { hashLoginToken, loginLinkClaimOutcome, loginLinkClaimWhere } from '@/lib/login-link';

export async function claimLoginToken(token: string): Promise<{ email: string } | null> {
  const now = new Date();
  const tokenHash = hashLoginToken(token);
  const claimed = await prisma.loginLink.updateMany({
    where: loginLinkClaimWhere(tokenHash, now),
    data: { consumedAt: now },
  });
  if (loginLinkClaimOutcome(claimed.count) !== 'claimed') return null;
  const row = await prisma.loginLink.findUnique({
    where: { tokenHash },
    select: { email: true },
  });
  return row?.email ? { email: row.email } : null;
}

/**
 * Verifies a login token and consumes it. Returns the site user when this
 * address has one. A list-only subscriber claims nothing here — the page
 * action sends them to preferences instead of creating an account.
 */
export async function userForLoginToken(token: string) {
  const secret = emailTokenSecret();
  if (!secret) return null;
  const verified = verifyEmailToken(token, secret, 'login');
  if (!verified.ok) return null;
  const claimed = await claimLoginToken(token);
  if (!claimed) return null;
  if (!emailHashMatches(claimed.email, verified.emailHash)) return null;
  if (verified.subscriberId) {
    const sub = await prisma.subscriber.findUnique({
      where: { id: verified.subscriberId },
      select: { tokenVersion: true, email: true },
    });
    if (!sub || sub.tokenVersion !== verified.tokenVersion) return null;
    if (!emailHashMatches(sub.email, verified.emailHash)) return null;
  }
  const user = await prisma.user.findFirst({
    where: { email: { equals: claimed.email, mode: 'insensitive' }, archivedAt: null },
    select: { id: true, email: true, name: true, role: true },
  });
  if (!user?.email || !emailHashMatches(user.email, verified.emailHash)) return null;
  return user;
}
