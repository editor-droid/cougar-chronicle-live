import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import {
  emailHashMatches,
  emailTokenSecret,
  verifyEmailToken,
} from '@/lib/email-tokens';
import { hashLoginToken, loginLinkClaimOutcome, loginLinkClaimWhere } from '@/lib/login-link';
import { planMagicLinkAccount, readerCreateData } from '@/lib/magic-link-account';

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

function isUniqueEmail(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

async function findUserByEmail(email: string) {
  return prisma.user.findFirst({
    where: { email: { equals: email, mode: 'insensitive' } },
    select: { id: true, email: true, name: true, role: true, archivedAt: true },
  });
}

/**
 * Insert a reader after the link is claimed. A concurrent insert keeps the
 * row that won, including its existing role.
 */
async function createReader(email: string, name: string | null) {
  const data = readerCreateData(email, name, new Date());
  try {
    return await prisma.user.create({
      data,
      select: { id: true, email: true, name: true, role: true, archivedAt: true },
    });
  } catch (error) {
    if (!isUniqueEmail(error)) throw error;
    return findUserByEmail(email);
  }
}

/**
 * Verifies a login token, claims it once, then returns the user for the
 * NextAuth session. An active list-only subscriber gets a reader account
 * here. This runs from the sign-in POST, not from the page view or the request.
 */
export async function userForLoginToken(token: string) {
  const secret = emailTokenSecret();
  if (!secret) return null;
  const verified = verifyEmailToken(token, secret, 'login');
  if (!verified.ok) return null;
  const claimed = await claimLoginToken(token);
  if (!claimed) return null;
  if (!emailHashMatches(claimed.email, verified.emailHash)) return null;

  let subscriberActive = false;
  let subscriberName: string | null = null;
  if (verified.subscriberId) {
    const sub = await prisma.subscriber.findUnique({
      where: { id: verified.subscriberId },
      select: { tokenVersion: true, email: true, isActive: true, name: true },
    });
    if (!sub || sub.tokenVersion !== verified.tokenVersion) return null;
    if (!emailHashMatches(sub.email, verified.emailHash)) return null;
    subscriberActive = sub.isActive;
    subscriberName = sub.name;
  }

  const existing = await findUserByEmail(claimed.email);
  const plan = planMagicLinkAccount({
    claimed: true,
    subscriberActive,
    existingUser: existing
      ? { role: existing.role, archived: Boolean(existing.archivedAt) }
      : null,
  });
  if (plan.action === 'none') return null;
  if (plan.action === 'sign-in') {
    if (!existing?.email || existing.archivedAt) return null;
    if (!emailHashMatches(existing.email, verified.emailHash)) return null;
    return existing;
  }

  const created = await createReader(claimed.email, subscriberName);
  if (!created?.email || created.archivedAt) return null;
  if (!emailHashMatches(created.email, verified.emailHash)) return null;
  return created;
}
