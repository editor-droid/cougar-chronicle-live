'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { escapeEmailHtml, isValidEmail, sendOneEmail } from '@/lib/email';
import { emailLinkRequestAllowed, preferenceLinkPlan } from '@/lib/email-link-ack';
import {
  emailTokenSecret,
  PREFS_LINK_TTL_MS,
  preferencePageUrl,
  signEmailToken,
  subscriberBindingOk,
  verifyEmailToken,
} from '@/lib/email-tokens';
import { getClientIp } from '@/lib/rate-limit';
import { configuredSiteOrigin } from '@/lib/site-origin';
import { findSubscriberByEmail, saveSubscriberPreferences, unsubscribeSubscriber } from '@/lib/subscriber-admin';
import { prefsFromForm } from '@/lib/subscriber-prefs';

function preferenceMail(url: string): string {
  const href = escapeEmailHtml(url);
  return `
    <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto; color: #1A1A1A;">
      <h1 style="color: #1B2253; font-family: Georgia, serif; font-size: 28px;">The Cougar Chronicle</h1>
      <p>Use the link below to choose which emails you get. It expires in 7 days.</p>
      <p><a href="${href}" style="display: inline-block; background: #1B2253; color: #fff; text-decoration: none; padding: 12px 20px; border-radius: 4px; font-weight: bold;">Update preferences</a></p>
      <p style="font-size: 12px; color: #666;">If you did not ask for this, you can ignore it.</p>
    </div>
  `;
}

export async function requestPreferenceLink(formData: FormData) {
  const email = String(formData.get('email') || '').trim().toLowerCase();
  const headerList = await headers();
  const ip = getClientIp({ headers: headerList });
  const validEmail = isValidEmail(email);
  const rateLimited = !emailLinkRequestAllowed('prefs', ip, email);
  const secret = emailTokenSecret();
  let subscriberFound = false;
  if (validEmail && !rateLimited && secret) {
    const subscriber = await findSubscriberByEmail(email);
    subscriberFound = Boolean(subscriber);
    const plan = preferenceLinkPlan({
      validEmail,
      rateLimited,
      subscriberFound,
      secretPresent: true,
    });
    if (plan.send && subscriber) {
      const token = signEmailToken({
        purpose: 'prefs',
        subscriberId: subscriber.id,
        tokenVersion: subscriber.tokenVersion,
        email: subscriber.email,
        secret,
        ttlMs: PREFS_LINK_TTL_MS,
      });
      if (token) {
        const url = preferencePageUrl(configuredSiteOrigin(), token);
        await sendOneEmail({
          to: subscriber.email,
          subject: 'Your Cougar Chronicle email preferences',
          html: preferenceMail(url),
        });
      }
    }
  }
  redirect('/email-preferences?sent=1');
}

async function subscriberForToken(token: string, purpose: 'prefs' | 'unsubscribe') {
  const secret = emailTokenSecret();
  if (!secret) return null;
  const verified = verifyEmailToken(token, secret, purpose);
  if (!verified.ok) return null;
  const subscriber = await prisma.subscriber.findUnique({ where: { id: verified.subscriberId } });
  if (!subscriber || !subscriberBindingOk(subscriber, verified)) return null;
  return { subscriber, verified, secret };
}

export async function saveEmailPreferences(formData: FormData) {
  const token = String(formData.get('token') || '');
  const match = await subscriberForToken(token, 'prefs');
  if (!match) redirect('/email-preferences?error=invalid');
  await saveSubscriberPreferences(match.subscriber.email, prefsFromForm(formData), match.subscriber.name);
  const fresh = await prisma.subscriber.findUnique({ where: { id: match.subscriber.id } });
  if (!fresh?.isActive) redirect('/email-preferences?done=unsubscribed');
  const next = signEmailToken({
    purpose: 'prefs',
    subscriberId: fresh.id,
    tokenVersion: fresh.tokenVersion,
    email: fresh.email,
    secret: match.secret,
    ttlMs: Math.max(60_000, match.verified.expiresAt - Date.now()),
  });
  if (!next) redirect('/email-preferences?saved=1');
  redirect(`${preferencePageUrl(configuredSiteOrigin(), next)}&saved=1`);
}

export async function unsubscribeFromPreferences(formData: FormData) {
  const token = String(formData.get('token') || '');
  const match = await subscriberForToken(token, 'unsubscribe');
  if (!match) redirect('/email-preferences?error=invalid');
  await unsubscribeSubscriber(match.subscriber.email);
  redirect('/email-preferences?done=unsubscribed');
}
