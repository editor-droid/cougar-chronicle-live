import { siteOrigin } from '@/lib/scores/seo';

/**
 * Hosts that already appear in server-action allowedOrigins (next.config.ts)
 * plus the configured public site. Checkout return URLs must be one of these.
 */
const EXTRA_HOSTS = new Set([
  'thecougarchronicle.com',
  'www.thecougarchronicle.com',
  'cougar-chronicle-live-production-c994.up.railway.app',
  'cougar-chronicle-live.up.railway.app',
]);

export function configuredSiteOrigin(): string {
  try {
    return new URL(siteOrigin()).origin;
  } catch {
    return 'https://thecougarchronicle.com';
  }
}

export function isAllowedSiteOrigin(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase();
  const local = host === 'localhost' || host === '127.0.0.1';
  if (url.protocol === 'http:') {
    if (!local) return false;
    return url.port === '' || url.port === '3000' || url.port === '3001';
  }
  if (url.protocol !== 'https:') return false;
  if (local) return false;
  if (EXTRA_HOSTS.has(host) || host.endsWith('.up.railway.app')) return true;
  try {
    return host === new URL(configuredSiteOrigin()).hostname.toLowerCase();
  } catch {
    return false;
  }
}

/** First allowlisted origin, otherwise the configured site. Never the raw Origin header. */
export function siteOriginForRedirect(candidates: Array<string | null | undefined>): string {
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (!isAllowedSiteOrigin(candidate)) continue;
    try {
      return new URL(candidate).origin;
    } catch {
      continue;
    }
  }
  return configuredSiteOrigin();
}
