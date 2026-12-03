import { Resend } from 'resend';
import prisma from '@/lib/prisma';
import { isMarketingConfigured, marketingApiKey } from '@/lib/email';
import { prefsActive, type SubscriberPrefs } from '@/lib/subscriber-prefs';

export async function findSubscriberByEmail(email: string) {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  return prisma.subscriber.findFirst({
    where: { email: { equals: normalized, mode: 'insensitive' } },
  });
}

async function markResendSubscription(email: string, unsubscribed: boolean) {
  if (!isMarketingConfigured()) return;
  try {
    const updated = await new Resend(marketingApiKey()).contacts.update({
      email,
      unsubscribed,
    });
    if (updated.error && updated.error.name !== 'not_found') {
      console.error('Failed to update Resend contact:', updated.error.message);
    }
  } catch (error) {
    console.error('Failed to update Resend contact:', error);
  }
}

/**
 * Same write the account page uses: the Subscriber row only.
 * Turning the row off raises tokenVersion so mailed links stop working.
 * Segment membership is corrected the next time a broadcast syncs from this table.
 */
export async function saveSubscriberPreferences(
  email: string,
  prefs: SubscriberPrefs,
  name?: string | null,
) {
  const isActive = prefsActive(prefs);
  const existing = await findSubscriberByEmail(email);
  if (!existing) {
    if (!isActive) return;
    await prisma.subscriber.create({
      data: {
        email: email.trim(),
        name: name || null,
        isActive,
        ...prefs,
      },
    });
    return;
  }
  const turningOff = existing.isActive && !isActive;
  const turningOn = !existing.isActive && isActive;
  await prisma.subscriber.update({
    where: { id: existing.id },
    data: {
      ...prefs,
      isActive,
      ...(turningOff ? { tokenVersion: { increment: 1 } } : {}),
    },
  });
  // Same contact update the subscribe route uses, so a later opt-in is deliverable again.
  if (turningOn) await markResendSubscription(existing.email, false);
}

/** Same stop as the public unsubscribe action: database plus the Resend contact flag. */
export async function unsubscribeSubscriber(email: string) {
  const existing = await findSubscriberByEmail(email);
  const address = existing?.email || email.trim();
  if (existing) {
    await prisma.subscriber.update({
      where: { id: existing.id },
      data: { isActive: false, tokenVersion: { increment: 1 } },
    });
  }
  if (address) await markResendSubscription(address, true);
}
