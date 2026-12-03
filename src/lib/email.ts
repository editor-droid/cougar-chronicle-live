import { Resend } from 'resend';
import { DONATION_SOURCE } from './donations';
import { isAugustFundraiserWindow } from './membership-constants';
import { rewriteMediaUrl } from './media-url';

/** Verified Resend domain — use this for every outbound message. */
export const NEWSLETTER_FROM =
  'The Cougar Chronicle <newsletter@updates.thecougarchronicle.com>';

export function isResendConfigured(): boolean {
  const key = process.env.RESEND_API_KEY || '';
  return Boolean(key) && !key.includes('placeholder') && !key.includes('fallback');
}

/**
 * Broadcasts need a key that can manage contacts and segments.
 * Falls back to RESEND_API_KEY when a separate marketing key is not set.
 */
export function marketingApiKey(): string {
  return (process.env.RESEND_MARKETING_API_KEY || process.env.RESEND_API_KEY || '').trim();
}

export function isMarketingConfigured(): boolean {
  const key = marketingApiKey();
  return Boolean(key) && !key.includes('placeholder') && !key.includes('fallback') && !key.includes('unconfigured');
}

export function getResend(): Resend {
  return new Resend(process.env.RESEND_API_KEY || 're_unconfigured');
}

export async function sendOneEmail(opts: {
  to: string | string[];
  subject: string;
  html: string;
  from?: string;
}): Promise<{ ok: true; id?: string } | { ok: false; error: string }> {
  if (!isResendConfigured()) {
    console.warn('[email] skipped (RESEND_API_KEY missing)', opts.subject);
    return { ok: false, error: 'not_configured' };
  }
  const result = await getResend().emails.send({
    from: opts.from || NEWSLETTER_FROM,
    to: opts.to,
    subject: opts.subject,
    html: opts.html,
  });
  if (result.error) {
    console.error('[email] send failed', opts.subject, result.error);
    return { ok: false, error: result.error.message };
  }
  return { ok: true, id: result.data?.id };
}

/** Strict-enough email check for subscribe + broadcast (blocks probes / SQL noise). */
const EMAIL_RE =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export function isValidEmail(email: unknown): email is string {
  if (!email || typeof email !== 'string') return false;
  const e = email.trim();
  if (e.length < 5 || e.length > 254) return false;
  if (!EMAIL_RE.test(e)) return false;
  // Known injection / scanner junk
  if (/sample@email\.tst/i.test(e)) return false;
  if (/(sleep\s*\(|waitfor|pg_sleep|xor\s*\(|\bunion\b|\bselect\b|\bdrop\b)/i.test(e)) return false;
  if (/['"`;]/.test(e)) return false;
  // Resend rejects the entire story broadcast if a segment contains @example.com.
  const domain = e.slice(e.lastIndexOf('@') + 1).toLowerCase();
  if (
    domain === 'example.com' ||
    domain.endsWith('.example.com') ||
    domain === 'example.org' ||
    domain.endsWith('.example.org') ||
    domain === 'example.net' ||
    domain.endsWith('.example.net') ||
    domain.endsWith('.example') ||
    domain === 'test' ||
    domain.endsWith('.test') ||
    domain === 'invalid' ||
    domain.endsWith('.invalid') ||
    domain === 'localhost' ||
    domain.endsWith('.localhost')
  ) {
    return false;
  }
  return true;
}

/**
 * Append a small, stable UTM set. Only use on share + newsletter links — not site nav.
 *
 * Share channels: native | copy | twitter | facebook | email
 * Newsletter: source=newsletter, medium=email
 *
 * Note: iMessage is not a separate web API. When the user picks Messages in the
 * OS share sheet, that uses the "native" URL (same as AirDrop / Notes / etc.).
 */
export function withUtm(
  href: string,
  params: { source: string; medium: string; campaign?: string }
): string {
  try {
    // Support absolute and relative URLs
    const base =
      href.startsWith('http://') || href.startsWith('https://')
        ? href
        : `https://thecougarchronicle.com${href.startsWith('/') ? '' : '/'}${href}`;
    const u = new URL(base);
    // Drop prior utm_* so we don't stack tags if someone re-shares a tracked link
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].forEach((k) =>
      u.searchParams.delete(k)
    );
    u.searchParams.set('utm_source', params.source);
    u.searchParams.set('utm_medium', params.medium);
    if (params.campaign) u.searchParams.set('utm_campaign', params.campaign);

    // If input was relative, return path + query (+ hash) only for same-origin helpers;
    // callers that need absolute (emails, share) pass absolute or we return full URL.
    if (href.startsWith('http://') || href.startsWith('https://')) {
      return u.toString();
    }
    return `${u.pathname}${u.search}${u.hash}`;
  } catch {
    return href;
  }
}

const PLACEHOLDER_IMAGE_RE = /\/images\/(default-article|default-og)\.(jpg|png|jpeg|webp)(\?|$)/i;

function siteOrigin(origin?: string): string {
  const raw = (origin || process.env.NEXTAUTH_URL || 'https://thecougarchronicle.com').trim();
  return raw.replace(/\/$/, '') || 'https://thecougarchronicle.com';
}

/** Escape text interpolated into newsletter HTML. */
export function escapeEmailHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Public HTTPS URL an email client (or Gmail's image proxy) can fetch.
 * Never point at /_next/image — clients load src directly.
 */
export function absoluteEmailImageUrl(
  url: string | null | undefined,
  origin?: string
): string | null {
  if (!url || typeof url !== 'string') return null;
  let src = rewriteMediaUrl(url.trim());
  if (!src) return null;
  if (src.startsWith('data:') || src.includes('/_next/image')) return null;
  if (PLACEHOLDER_IMAGE_RE.test(src)) return null;
  if (src.startsWith('//')) src = `https:${src}`;
  if (src.startsWith('/')) src = `${siteOrigin(origin)}${src}`;
  if (src.startsWith('http://')) src = `https://${src.slice('http://'.length)}`;
  if (!/^https:\/\//i.test(src)) return null;
  if (/^https:\/\/(localhost|127\.0\.0\.1)[:/]/i.test(src)) return null;
  return src;
}

function linkedImgTag(opts: {
  src: string;
  href: string;
  alt: string;
  width: number;
}): string {
  const w = opts.width;
  return `<a href="${escapeEmailHtml(opts.href)}" style="text-decoration:none;display:block;">
      <img src="${escapeEmailHtml(opts.src)}" alt="${escapeEmailHtml(opts.alt)}" width="${w}" border="0" style="display:block;width:100%;max-width:${w}px;height:auto;border:0;border-radius:6px;" />
    </a>`;
}

/** Full-width hero (instant post/video). Empty string if no usable image. */
export function newsletterHeroImageHtml(opts: {
  src: string | null | undefined;
  href: string;
  alt: string;
  origin?: string;
}): string {
  const src = absoluteEmailImageUrl(opts.src, opts.origin);
  if (!src) return '';
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 22px 0;">
      <tr>
        <td>
          ${linkedImgTag({ src, href: opts.href, alt: opts.alt, width: 600 })}
        </td>
      </tr>
    </table>`;
}

/** Digest / related-story row: optional thumb + title + meta. */
export function newsletterStoryRowHtml(opts: {
  href: string;
  title: string;
  meta?: string;
  imageSrc?: string | null;
  imageAlt?: string;
  origin?: string;
}): string {
  const src = absoluteEmailImageUrl(opts.imageSrc, opts.origin);
  const title = `<a href="${escapeEmailHtml(opts.href)}" style="color:#1B2253;font-weight:bold;font-family:Georgia,serif;font-size:17px;text-decoration:none;line-height:1.35;">${escapeEmailHtml(opts.title)}</a>`;
  const meta = opts.meta
    ? `<br/><span style="color:#6B7280;font-size:13px;text-transform:uppercase;letter-spacing:0.04em;">${escapeEmailHtml(opts.meta)}</span>`
    : '';

  if (!src) {
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 18px 0;">
      <tr><td>${title}${meta}</td></tr>
    </table>`;
  }

  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 18px 0;">
      <tr>
        <td valign="top" width="120" style="width:120px;padding-right:14px;">
          ${linkedImgTag({ src, href: opts.href, alt: opts.imageAlt || opts.title, width: 120 })}
        </td>
        <td valign="top">${title}${meta}</td>
      </tr>
    </table>`;
}

const DONATE_AMOUNTS = [10, 25, 50, 100] as const;

function donateEmailHref(opts: {
  origin: string;
  amount?: number;
  sourceDetail?: string;
  campaign: string;
}): string {
  const inAugust = isAugustFundraiserWindow();
  const path = inAugust ? '/fundraiser' : '/donate';
  const params = new URLSearchParams({ from: DONATION_SOURCE.NEWSLETTER });
  if (opts.amount) params.set('amount', String(opts.amount));
  if (opts.sourceDetail) params.set('article', opts.sourceDetail);
  return withUtm(`${siteOrigin(opts.origin)}${path}?${params.toString()}`, {
    source: 'newsletter',
    medium: 'email',
    campaign: opts.campaign,
  });
}

/** Donation ask for Chronicle list emails. Amount links open the donate page. */
export function newsletterDonateHtml(opts: {
  origin: string;
  campaign?: string;
  sourceDetail?: string;
}): string {
  const campaign = opts.campaign || 'newsletter-donate';
  const otherHref = escapeEmailHtml(donateEmailHref({ origin: opts.origin, sourceDetail: opts.sourceDetail, campaign }));
  const buttons = DONATE_AMOUNTS.map((amount) => {
    const href = escapeEmailHtml(
      donateEmailHref({ origin: opts.origin, amount, sourceDetail: opts.sourceDetail, campaign })
    );
    const filled = amount === 25 || amount === 50;
    const style = filled
      ? 'display:inline-block;background-color:#1B2253;color:#ffffff;text-decoration:none;padding:8px 14px;border-radius:4px;font-weight:bold;font-family:Arial,Helvetica,sans-serif;font-size:14px;border:1px solid #1B2253;'
      : 'display:inline-block;background-color:#ffffff;color:#1B2253;text-decoration:none;padding:8px 14px;border-radius:4px;font-weight:bold;font-family:Arial,Helvetica,sans-serif;font-size:14px;border:1px solid #1B2253;';
    return `<td style="padding:0 8px 8px 0;"><a href="${href}" style="${style}">$${amount}</a></td>`;
  }).join('');

  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:28px 0 8px 0;">
      <tr>
        <td style="padding:18px 18px 16px 18px;background-color:#f4f6fb;border-left:4px solid #1B2253;border-radius:6px;">
          <p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:bold;letter-spacing:0.08em;text-transform:uppercase;color:#1B2253;">Support The Cougar Chronicle</p>
          <p style="margin:8px 0 0;font-family:Georgia,serif;font-size:18px;line-height:1.35;color:#1A1A1A;">Independent reporting at BYU exists because readers fund it.</p>
          <p style="margin:8px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#444444;">Your gift keeps this newsroom accountable to campus — not advertisers or the administration.</p>
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:14px;"><tr>${buttons}</tr></table>
          <p style="margin:4px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:14px;"><a href="${otherHref}" style="color:#1B2253;font-weight:bold;text-decoration:underline;">Other amount</a></p>
        </td>
      </tr>
    </table>`;
}

/**
 * Shared footer for subscriber emails.
 * Broadcasts use Resend contact properties so each person gets their own link.
 * The pipe fallback is the email-in page when a contact has no property yet.
 * Per-recipient mail passes the signed URLs directly.
 */
export function newsletterEmailFooter(
  origin: string,
  personal?: { prefsUrl: string; unsubscribeUrl: string },
): string {
  const prefs = personal?.prefsUrl || `{{{prefs_url|${origin}/email-preferences}}}`;
  const unsub = personal?.unsubscribeUrl || `{{{unsub_url|${origin}/email-preferences}}}`;
  const account = `${origin}/view-account`;
  const compliance = personal
    ? ''
    : `<p style="font-size: 11px; color: #bbb; text-align: center; line-height: 1.6; margin: 8px 0 0 0;"><a href="{{{RESEND_UNSUBSCRIBE_URL}}}" style="color: #bbb; text-decoration: underline;">Unsubscribe via your mail client</a></p>`;
  return `
    <hr style="border: none; border-top: 1px solid #eaeaea; margin-top: 40px; margin-bottom: 16px;" />
    <p style="font-size: 12px; color: #999; text-align: center; line-height: 1.6; margin: 0 0 8px 0;">
      You are receiving this email because you subscribed to The Cougar Chronicle.
      This is not a transactional message — you can opt out anytime.
    </p>
    <p style="font-size: 12px; color: #999; text-align: center; line-height: 1.6; margin: 0;">
      <a href="${prefs}" style="color: #1B2253; text-decoration: underline;">Update preferences</a>
      &nbsp;·&nbsp;
      <a href="${unsub}" style="color: #1B2253; text-decoration: underline;">Unsubscribe</a>
      &nbsp;·&nbsp;
      <a href="${account}" style="color: #1B2253; text-decoration: underline;">View account</a>
    </p>
    ${compliance}
  `;
}
