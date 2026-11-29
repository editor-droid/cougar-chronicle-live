/**
 * Google sign-in policy that keeps the linking flag.
 * Existing Google users already have an Account row and do not need the flag.
 * The flag stays so a reader who registered with a password (emailVerified null)
 * can still use "Sign in with Google" the first time. On that first link we
 * drop the password so a squatted unverified account cannot keep password access
 * after the real Google owner arrives. Staff passwords are left alone.
 */

export function googleProfileEmailVerified(profile: unknown): boolean {
  if (!profile || typeof profile !== 'object') return false;
  const value = (profile as { email_verified?: unknown }).email_verified;
  return value === true || value === 'true';
}

export type GoogleSignInDecision = 'allow' | 'deny';

export function googleSignInDecision(input: {
  archived: boolean;
  alreadyLinked: boolean;
  emailVerifiedByGoogle: boolean;
}): GoogleSignInDecision {
  if (input.archived) return 'deny';
  if (input.alreadyLinked) return 'allow';
  if (!input.emailVerifiedByGoogle) return 'deny';
  return 'allow';
}

export function clearPasswordOnGoogleLink(user: {
  role: string;
  emailVerified: Date | null;
  password: string | null;
}): boolean {
  return user.role === 'USER' && user.emailVerified == null && Boolean(user.password);
}

/** Fresh role for the session. Null means the session must end (missing or archived). */
export function sessionClaimsFromUser(
  user: { role: string; archivedAt: Date | null } | null,
): { role: string } | null {
  if (!user || user.archivedAt) return null;
  return { role: user.role };
}

/**
 * A reader session issued before Google verified the email is the squatted
 * password login. End it. The Google sign-in that just verified the email
 * is a new token and stays. Staff sessions are left in place.
 */
export function sessionIssuedBeforeEmailLink(input: {
  role: string;
  emailVerified: Date | null;
  tokenIat: number | null;
  isNewSignIn: boolean;
}): boolean {
  if (input.isNewSignIn || input.role !== 'USER' || !input.emailVerified || input.tokenIat == null) {
    return false;
  }
  return input.emailVerified.getTime() > input.tokenIat * 1000 + 5000;
}
