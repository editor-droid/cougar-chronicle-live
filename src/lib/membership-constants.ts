/** Named “supporter” gift on /fundraiser (recognition only — no membership unlock). */
export const AUGUST_SUPPORTER_MIN = 25;

/** Min gift on /fundraiser in August for full membership perks (1 year). */
export const AUGUST_MEMBERSHIP_MIN = 48;

/** Chronicle Member price on /membership. */
export const MEMBERSHIP_ANNUAL_DOLLARS = 48;

export const MEMBERSHIP_PRICE_LABEL = `$${MEMBERSHIP_ANNUAL_DOLLARS}/year`;

/** Shown under the price on /membership. */
export const MEMBERSHIP_PRICE_NOTE = 'About $4/month · Cancel anytime';

export const MEMBERSHIP_CHECKOUT_LABEL = `Become a Member — ${MEMBERSHIP_PRICE_LABEL}`;

/** "What you get" on /membership. Newsletter support block uses the same list. */
export const MEMBERSHIP_BENEFITS = [
  'Unlimited access to every premium digital article, all year',
  'Annual Print Volume PDF the day it drops (one Volume per year)',
  'Three gift unlocks to share premium stories with friends',
  'Support independent student journalism — reader-funded, no ads driving coverage',
  'Member status on your account; cancel anytime through Stripe',
] as const;

/** Calendar August (any year) — campaign window for fundraiser membership perk. Safe for client. */
export function isAugustFundraiserWindow(date = new Date()): boolean {
  return date.getMonth() === 7; // 0-indexed: August = 7
}
