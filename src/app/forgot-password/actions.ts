'use server';

import { randomBytes } from 'crypto';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { passwordResetEmailHtml, sendOneEmail } from '@/lib/email';
import { forgotPasswordAllowed } from '@/lib/forgot-password-limit';
import { getClientIp } from '@/lib/rate-limit';

function publicSiteOrigin(): string {
  const candidates = [
    process.env.NEXTAUTH_URL,
    process.env.AUTH_URL,
    process.env.NEXT_PUBLIC_SITE_URL,
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    try {
      const url = new URL(raw);
      const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
      if (isLocal && process.env.NODE_ENV === 'production') continue;
      return url.origin;
    } catch {
      // ignore malformed env values
    }
  }
  return 'https://thecougarchronicle.com';
}

export async function requestPasswordReset(formData: FormData) {
  const email = String(formData.get('email') || '')
    .trim()
    .toLowerCase();

  const headerList = await headers();
  const allowed = forgotPasswordAllowed(getClientIp({ headers: headerList }), email);
  // Always the same "sent" page, including when the limit trips or the email is unknown.
  if (allowed && email) {
    const user = await prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
    });

    if (user?.email) {
      const identifier = user.email.trim().toLowerCase();
      const token = randomBytes(32).toString('hex');
      const expires = new Date(Date.now() + 1000 * 60 * 60); // 1 hour

      await prisma.verificationToken.deleteMany({ where: { identifier } });
      await prisma.verificationToken.create({
        data: { identifier, token, expires },
      });

      const resetUrl = `${publicSiteOrigin()}/reset-password?token=${token}&email=${encodeURIComponent(identifier)}`;

      await sendOneEmail({
        from: 'The Cougar Chronicle <noreply@updates.thecougarchronicle.com>',
        to: identifier,
        subject: 'Reset your password - The Cougar Chronicle',
        html: passwordResetEmailHtml(resetUrl),
      });
    }
  }

  redirect('/forgot-password?sent=true');
}
