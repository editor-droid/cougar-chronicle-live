import { publicRegistrationRole } from '@/lib/roles';

export type MagicLinkAccountPlan =
  | { action: 'sign-in'; create: false; role: string }
  | {
      action: 'create';
      create: true;
      role: 'USER';
      password: null;
      emailVerified: true;
    }
  | { action: 'none'; create: false };

/**
 * What to do after a login link has already been claimed.
 * A new account is only for an active subscriber who has no user yet.
 * The role is whatever public registration uses, which is always a reader.
 */
export function planMagicLinkAccount(input: {
  claimed: boolean;
  subscriberActive: boolean;
  existingUser: { role: string; archived: boolean } | null;
}): MagicLinkAccountPlan {
  if (!input.claimed) return { action: 'none', create: false };
  if (input.existingUser) {
    if (input.existingUser.archived) return { action: 'none', create: false };
    return { action: 'sign-in', create: false, role: input.existingUser.role };
  }
  if (!input.subscriberActive) return { action: 'none', create: false };
  return {
    action: 'create',
    create: true,
    role: publicRegistrationRole(),
    password: null,
    emailVerified: true,
  };
}

/** Fields for the reader row. Role cannot be chosen by the caller. */
export function readerCreateData(email: string, name: string | null, now: Date) {
  return {
    email: email.trim(),
    name: name?.trim() || null,
    role: publicRegistrationRole(),
    password: null as string | null,
    emailVerified: now,
  };
}
