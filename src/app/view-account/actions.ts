'use server';

import { AuthError } from 'next-auth';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { signIn } from '@/auth';
import prisma from '@/lib/prisma';
import { escapeEmailHtml, isValidEmail, sendOneEmail } from '@/lib/email';
import { accountLinkPlan, emailLinkRequestAllowed } from '@/lib/email-link-ack';
import {
  emailHashMatches,
  emailTokenSecret,
  LOGIN_LINK_TTL_MS,
  PREFS_LINK_TTL_MS,
  preferencePageUrl,
  signEmailToken,
  verifyEmailToken,
} from '@/lib/email-tokens';
import { hashLoginToken, loginLinkIsOpen } from '@/lib/login-link';
import { claimLoginToken } from '@/lib/login-link-db';
import { getClientIp } from '@/lib/rate-limit';
import { configuredSiteOrigin } from '@/lib/site-origin';
import { findSubscriberByEmail } from '@/lib/subscriber-admin';

export async function requestAccountLink(formData: FormData) {
  const email = String(formData.get('email') || '').trim().toLowerCase();
  const headerList = await headers();
  const ip = getClientIp({ headers: headerList });
  const validEmail = isValidEmail(email);
  const rateLimited = !emailLinkRequestAllowed('account', ip, email);
  const secret = emailTokenSecret();
  if (validEmail && !rateLimited && secret) {
    const [subscriber, user] = await Promise.all([
      findSubscriberByEmail(email),
      prisma.user.findFirst({
        where: { email: { equals: email, mode: 'insensitive' }, archivedAt: null },
        select: { id: true, email: true },
      }),
    ]);
    const plan = accountLinkPlan({
      validEmail,
      rateLimited,
      subscriberFound: Boolean(subscriber),
      userFound: Boolean(user?.email),
      secretPresent: true,
    });
    const address = subscriber?.email || user?.email;
    if (plan.send && address) {
      const token = signEmailToken({
        purpose: 'login',
        subscriberId: subscriber?.id || '',
        tokenVersion: subscriber?.tokenVersion ?? 0,
        email: address,
        secret,
        ttlMs: LOGIN_LINK_TTL_MS,
      });
      if (token) {
        await prisma.loginLink.create({
          data: {
            tokenHash: hashLoginToken(token),
            email: address,
            expiresAt: new Date(Date.now() + LOGIN_LINK_TTL_MS),
          },
        });
        const url = `${configuredSiteOrigin()}/view-account/open?token=${encodeURIComponent(token)}`;
        const href = escapeEmailHtml(url);
        await sendOneEmail({
          to: address,
          subject: 'Your Cougar Chronicle sign-in link',
          html: `
            <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto; color: #1A1A1A;">
              <h1 style="color: #1B2253; font-family: Georgia, serif; font-size: 28px;">The Cougar Chronicle</h1>
              <p>This sign-in link expires in 15 minutes and works once. Open it, then choose Continue.</p>
              <p><a href="${href}" style="display: inline-block; background: #1B2253; color: #fff; text-decoration: none; padding: 12px 20px; border-radius: 4px; font-weight: bold;">Continue</a></p>
              <p style="font-size: 12px; color: #666;">If you did not ask for this, you can ignore it.</p>
            </div>
          `,
        });
      }
    }
  }
  redirect('/view-account?sent=1');
}

export async function openAccountLink(formData: FormData) {
  const token = String(formData.get('token') || '');
  const secret = emailTokenSecret();
  if (!secret) redirect('/view-account?error=invalid');
  const verified = verifyEmailToken(token, secret, 'login');
  if (!verified.ok) redirect('/view-account?error=invalid');

  const row = await prisma.loginLink.findUnique({ where: { tokenHash: hashLoginToken(token) } });
  if (!row || !loginLinkIsOpen(row, Date.now()) || !emailHashMatches(row.email, verified.emailHash)) {
    redirect('/view-account?error=invalid');
  }

  if (verified.subscriberId) {
    const subscriber = await prisma.subscriber.findUnique({ where: { id: verified.subscriberId } });
    if (
      !subscriber ||
      subscriber.tokenVersion !== verified.tokenVersion ||
      !emailHashMatches(subscriber.email, verified.emailHash)
    ) {
      await claimLoginToken(token);
      redirect('/view-account?error=invalid');
    }
  }

  const user = await prisma.user.findFirst({
    where: { email: { equals: row.email, mode: 'insensitive' }, archivedAt: null },
    select: { id: true },
  });
  if (user) {
    try {
      await signIn('email-link', { token, redirectTo: '/account' });
    } catch (error) {
      if (error instanceof AuthError) redirect('/view-account?error=invalid');
      throw error;
    }
    return;
  }

  const claimed = await claimLoginToken(token);
  if (!claimed) redirect('/view-account?error=invalid');
  if (verified.subscriberId) {
    const subscriber = await prisma.subscriber.findUnique({ where: { id: verified.subscriberId } });
    if (subscriber && subscriber.tokenVersion === verified.tokenVersion) {
      const prefs = signEmailToken({
        purpose: 'prefs',
        subscriberId: subscriber.id,
        tokenVersion: subscriber.tokenVersion,
        email: subscriber.email,
        secret,
        ttlMs: PREFS_LINK_TTL_MS,
      });
      if (prefs) redirect(preferencePageUrl(configuredSiteOrigin(), prefs));
    }
  }
  redirect('/email-preferences');
}
