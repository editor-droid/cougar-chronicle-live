import { rateLimit } from '@/lib/rate-limit';

/** In-memory, same as the other limits. One process does not see another's counts. */
export const FORGOT_PASSWORD_IP_LIMIT = 5;
export const FORGOT_PASSWORD_IP_WINDOW_MS = 15 * 60 * 1000;
export const FORGOT_PASSWORD_EMAIL_LIMIT = 3;
export const FORGOT_PASSWORD_EMAIL_WINDOW_MS = 60 * 60 * 1000;

export function forgotPasswordAllowed(ip: string, email: string): boolean {
  const byIp = rateLimit(
    `forgot:${ip || 'unknown'}`,
    FORGOT_PASSWORD_IP_LIMIT,
    FORGOT_PASSWORD_IP_WINDOW_MS,
  );
  const normalized = email.trim().toLowerCase();
  const byEmail = normalized
    ? rateLimit(`forgot-email:${normalized}`, FORGOT_PASSWORD_EMAIL_LIMIT, FORGOT_PASSWORD_EMAIL_WINDOW_MS)
    : { success: true };
  return byIp.success && byEmail.success;
}
