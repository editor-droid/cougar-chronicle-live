import { createHash } from 'node:crypto';

export function hashLoginToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function loginLinkIsOpen(
  row: { consumedAt: number | Date | null; expiresAt: number | Date },
  now: number,
): boolean {
  if (row.consumedAt != null) return false;
  const exp = row.expiresAt instanceof Date ? row.expiresAt.getTime() : row.expiresAt;
  return exp > now;
}

/** Same predicate the database update uses, so a second claim matches nothing. */
export function loginLinkClaimWhere(tokenHash: string, now: Date) {
  return {
    tokenHash,
    consumedAt: null,
    expiresAt: { gt: now },
  };
}

export function loginLinkClaimOutcome(count: number): 'claimed' | 'replayed' {
  return count === 1 ? 'claimed' : 'replayed';
}

/**
 * In-memory form of the atomic claim. Production uses updateMany with
 * loginLinkClaimWhere so two requests cannot both win.
 */
export function applyLoginLinkClaim(
  row: { tokenHash: string; consumedAt: number | null; expiresAt: number },
  tokenHash: string,
  now: number,
): boolean {
  if (row.tokenHash !== tokenHash) return false;
  if (!loginLinkIsOpen(row, now)) return false;
  row.consumedAt = now;
  return true;
}
