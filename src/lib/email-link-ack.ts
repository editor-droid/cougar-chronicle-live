import { rateLimit } from '@/lib/rate-limit';

/** Shown for every preference request. Does not say whether the address exists. */
export const PREFERENCE_LINK_ACK = 'If that address is subscribed, we sent a link.';

/** Shown for every account-link request. Same words when the address is unknown. */
export const ACCOUNT_LINK_ACK = 'If that address is on our list, we sent a sign-in link.';

const IP_LIMIT = 5;
const IP_WINDOW_MS = 15 * 60 * 1000;
const EMAIL_LIMIT = 3;
const EMAIL_WINDOW_MS = 60 * 60 * 1000;

export function emailLinkRequestAllowed(kind: 'prefs' | 'account', ip: string, email: string): boolean {
  const byIp = rateLimit(`${kind}-ip:${ip || 'unknown'}`, IP_LIMIT, IP_WINDOW_MS);
  const normalized = email.trim().toLowerCase();
  const byEmail = normalized
    ? rateLimit(`${kind}-email:${normalized}`, EMAIL_LIMIT, EMAIL_WINDOW_MS)
    : { success: true };
  return byIp.success && byEmail.success;
}

export function preferenceLinkPlan(input: {
  validEmail: boolean;
  rateLimited: boolean;
  subscriberFound: boolean;
  secretPresent: boolean;
}): { message: string; send: boolean } {
  const send =
    input.validEmail && !input.rateLimited && input.subscriberFound && input.secretPresent;
  return { message: PREFERENCE_LINK_ACK, send };
}

export function accountLinkPlan(input: {
  validEmail: boolean;
  rateLimited: boolean;
  subscriberFound: boolean;
  userFound: boolean;
  secretPresent: boolean;
}): { message: string; send: boolean } {
  const send =
    input.validEmail &&
    !input.rateLimited &&
    (input.subscriberFound || input.userFound) &&
    input.secretPresent;
  return { message: ACCOUNT_LINK_ACK, send };
}
