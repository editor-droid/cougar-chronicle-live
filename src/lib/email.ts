import { Resend } from 'resend';
import { DONATION_SOURCE } from './donations';
import {
  isAugustFundraiserWindow,
  MEMBERSHIP_BENEFITS,
  MEMBERSHIP_CHECKOUT_LABEL,
  MEMBERSHIP_PRICE_NOTE,
} from './membership-constants';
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

/** Marker on the subscriber support block. Transactional mail must not include it. */
export const NEWSLETTER_SUPPORT_MARKER = 'data-cc-support="1"';

/** utm_campaign values for subscriber support links. */
export type SubscriberSupportCampaign = 'new_post' | 'digest' | 'welcome' | 'new_video';

/**
 * Support-block copy already published on the site.
 * Kicker: DonateBlurb.tsx. Headline: membership/page.tsx.
 * Pitch: fundraiser/page.tsx hero.
 */
const SUPPORT_KICKER = 'Support independent journalism';
const SUPPORT_HEADLINE = 'Independent journalism at BYU. Funded by readers.';
const SUPPORT_PITCH =
  "The Cougar Chronicle relies entirely on the generosity of readers like you. We're an independent student publication—not funded by BYU administration—and we don't run ads, so our reporting stays free to pursue the stories that matter.";

function donateEmailHref(opts: {
  origin: string;
  sourceDetail?: string;
  campaign: string;
}): string {
  const inAugust = isAugustFundraiserWindow();
  const path = inAugust ? '/fundraiser' : '/donate';
  const params = new URLSearchParams({ from: DONATION_SOURCE.NEWSLETTER });
  if (opts.sourceDetail) params.set('article', opts.sourceDetail);
  return withUtm(`${siteOrigin(opts.origin)}${path}?${params.toString()}`, {
    source: 'newsletter',
    medium: 'email',
    campaign: opts.campaign,
  });
}

function membershipEmailHref(origin: string, campaign: string): string {
  return withUtm(`${siteOrigin(origin)}/membership`, {
    source: 'newsletter',
    medium: 'email',
    campaign,
  });
}

/**
 * Table + VML button. Inline navy/white stays readable when a client skips
 * the dark-mode stylesheet; the stylesheet flips it when the card goes navy.
 */
function bulletproofDonateButton(href: string): string {
  const safeHref = escapeEmailHtml(href);
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0;">
      <tr>
        <td align="center" bgcolor="#1B2253" class="cc-btn-td" style="background-color:#1B2253;border-radius:4px;mso-padding-alt:14px 28px;">
          <!--[if mso]>
          <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${safeHref}" style="height:44px;v-text-anchor:middle;width:148px;" arcsize="10%" strokecolor="#1B2253" fillcolor="#1B2253">
            <w:anchorlock/>
            <center style="color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;">Donate</center>
          </v:roundrect>
          <![endif]-->
          <!--[if !mso]><!-->
          <a href="${safeHref}" class="cc-btn" style="display:inline-block;background-color:#1B2253;border:1px solid #1B2253;border-radius:4px;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;line-height:44px;text-align:center;text-decoration:none;padding:0 28px;mso-hide:all;"><span style="color:#ffffff;">Donate</span></a>
          <!--<![endif]-->
        </td>
      </tr>
    </table>`;
}

function supportDarkModeCss(): string {
  return `<style>
    @media (prefers-color-scheme: dark) {
      .cc-support, .cc-support td.cc-support-bg { background-color:#1B2253 !important; }
      .cc-kicker, .cc-headline, .cc-body, .cc-member, .cc-benefit, .cc-member-link { color:#FDFBF7 !important; }
      .cc-btn-td, .cc-btn { background-color:#FDFBF7 !important; border-color:#FDFBF7 !important; }
      .cc-btn, .cc-btn span { color:#1B2253 !important; }
    }
    [data-ogsc] .cc-support, [data-ogsc] .cc-support td.cc-support-bg { background-color:#1B2253 !important; }
    [data-ogsc] .cc-kicker, [data-ogsc] .cc-headline, [data-ogsc] .cc-body, [data-ogsc] .cc-member, [data-ogsc] .cc-benefit, [data-ogsc] .cc-member-link { color:#FDFBF7 !important; }
    [data-ogsc] .cc-btn-td, [data-ogsc] .cc-btn { background-color:#FDFBF7 !important; border-color:#FDFBF7 !important; }
    [data-ogsc] .cc-btn, [data-ogsc] .cc-btn span { color:#1B2253 !important; }
  </style>`;
}

/**
 * One support block for subscriber mail: donate button, then membership.
 * Sits after the story and before the footer. Not for transactional mail.
 */
export function newsletterDonateHtml(opts: {
  origin: string;
  campaign?: SubscriberSupportCampaign | string;
  sourceDetail?: string;
}): string {
  const campaign = opts.campaign || 'newsletter-donate';
  const donateHref = donateEmailHref({
    origin: opts.origin,
    sourceDetail: opts.sourceDetail,
    campaign,
  });
  const memberHref = escapeEmailHtml(membershipEmailHref(opts.origin, campaign));
  const benefits = MEMBERSHIP_BENEFITS.map(
    (benefit) => `<tr>
        <td valign="top" width="18" class="cc-kicker" style="width:18px;padding:0 8px 6px 0;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.45;color:#1B2253;font-weight:bold;">&#10003;</td>
        <td valign="top" class="cc-benefit" style="padding:0 0 6px 0;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.45;color:#444444;">${escapeEmailHtml(benefit)}</td>
      </tr>`
  ).join('');

  return `${supportDarkModeCss()}
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" class="cc-support" ${NEWSLETTER_SUPPORT_MARKER} bgcolor="#faf9f5" style="margin:28px 0 8px 0;background-color:#faf9f5;border:1px solid #E5E3D8;color-scheme:light dark;">
      <tr>
        <td width="4" bgcolor="#1B2253" style="width:4px;background-color:#1B2253;font-size:0;line-height:0;">&nbsp;</td>
        <td class="cc-support-bg" bgcolor="#faf9f5" style="background-color:#faf9f5;padding:22px 22px 20px 20px;">
          <p class="cc-kicker" style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:bold;letter-spacing:0.08em;text-transform:uppercase;color:#1B2253;">${escapeEmailHtml(SUPPORT_KICKER)}</p>
          <p class="cc-headline" style="margin:10px 0 0;font-family:Georgia,'Times New Roman',serif;font-size:22px;line-height:1.3;color:#1A1A1A;">${escapeEmailHtml(SUPPORT_HEADLINE)}</p>
          <p class="cc-body" style="margin:10px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#444444;">${escapeEmailHtml(SUPPORT_PITCH)}</p>
          <div style="margin-top:16px;">${bulletproofDonateButton(donateHref)}</div>
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:18px 0 14px 0;"><tr><td style="border-top:1px solid #E5E3D8;font-size:0;line-height:0;">&nbsp;</td></tr></table>
          <p class="cc-member" style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:18px;line-height:1.35;color:#1A1A1A;">${escapeEmailHtml(MEMBERSHIP_CHECKOUT_LABEL)}</p>
          <p class="cc-benefit" style="margin:4px 0 12px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.45;color:#6B7280;">${escapeEmailHtml(MEMBERSHIP_PRICE_NOTE)}</p>
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">${benefits}</table>
          <p style="margin:8px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.45;"><a href="${memberHref}" class="cc-member-link" style="color:#1B2253;font-weight:bold;text-decoration:underline;">Become a Member</a></p>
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

export type NewsletterListItem = {
  href: string;
  title: string;
  meta?: string;
  imageSrc?: string | null;
  imageAlt?: string;
};

/** Digest support block follows this many lead stories. */
export const DIGEST_SUPPORT_AFTER = 3;

function listRows(items: NewsletterListItem[], origin: string): string {
  return items
    .map((item) =>
      newsletterStoryRowHtml({
        href: item.href,
        title: item.title,
        meta: item.meta,
        imageSrc: item.imageSrc,
        imageAlt: item.imageAlt || item.title,
        origin,
      })
    )
    .join('');
}

/**
 * Weekly digest. The support block is once, after the top stories
 * (or after the first video when the week has no posts).
 */
export function renderDigestEmailHtml(opts: {
  origin: string;
  posts: NewsletterListItem[];
  videos: NewsletterListItem[];
}): string {
  const support = newsletterDonateHtml({
    origin: opts.origin,
    campaign: 'digest',
    sourceDetail: 'weekly-digest',
  });
  let before = '';
  let after = '';
  if (opts.posts.length > 0) {
    before = listRows(opts.posts.slice(0, DIGEST_SUPPORT_AFTER), opts.origin);
    const rest = listRows(opts.posts.slice(DIGEST_SUPPORT_AFTER), opts.origin);
    const videos =
      opts.videos.length > 0
        ? `<h3 style="color:#1B2253;font-family:Georgia,serif;margin:8px 0 16px 0;">Videos</h3>${listRows(opts.videos, opts.origin)}`
        : '';
    after = `${rest}${videos}`;
  } else if (opts.videos.length > 0) {
    before = `<h3 style="color:#1B2253;font-family:Georgia,serif;margin:8px 0 16px 0;">Videos</h3>${listRows(opts.videos.slice(0, 1), opts.origin)}`;
    after = listRows(opts.videos.slice(1), opts.origin);
  }
  const section = (html: string) => (html ? `<div style="margin:24px 0 0 0;">${html}</div>` : '');
  return `
    <div style="font-family:sans-serif;max-width:600px;margin:0 auto;color:#1A1A1A;">
      <div style="text-align:center;margin-bottom:24px;">
        <h1 style="color:#1B2253;font-family:Georgia,serif;font-size:28px;letter-spacing:-0.04em;text-transform:uppercase;">The Cougar Chronicle</h1>
        <p style="color:#6B7280;font-size:13px;text-transform:uppercase;letter-spacing:0.08em;">Weekly Digest</p>
      </div>
      <p style="font-size:16px;line-height:1.5;color:#444;">Here is what we published this week.</p>
      ${section(before)}
      ${support}
      ${section(after)}
      ${newsletterEmailFooter(opts.origin)}
    </div>
  `;
}

/** New-post broadcast. Support block is omitted when showDonateCta is false. */
export function renderPostBroadcastEmailHtml(opts: {
  origin: string;
  title: string;
  byline: string;
  excerpt: string;
  articleHref: string;
  heroHtml: string;
  pastPostsHtml: string;
  isBreaking?: boolean;
  isAmerica250?: boolean;
  showDonateCta?: boolean;
  slug?: string;
}): string {
  const articleHrefAttr = escapeEmailHtml(opts.articleHref);
  const kicker = opts.isBreaking
    ? `<p style="color: #b91c1c; font-size: 12px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.05em;">Breaking</p>`
    : opts.isAmerica250
      ? `<p style="color: #6B7280; font-size: 12px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.05em;">America 250</p>`
      : '';
  const donateHtml =
    opts.showDonateCta === false
      ? ''
      : newsletterDonateHtml({
          origin: opts.origin,
          campaign: 'new_post',
          sourceDetail: opts.slug,
        });
  return `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; color: #1A1A1A;">
        <div style="text-align: center; margin-bottom: 30px;">
          <h1 style="color: #1B2253; font-family: Georgia, serif; font-size: 32px; letter-spacing: -0.05em; text-transform: uppercase;">The Cougar Chronicle</h1>
        </div>
        ${kicker}
        <h2 style="font-family: Georgia, serif; font-size: 24px; color: #1A1A1A; line-height: 1.3;">
          <a href="${articleHrefAttr}" style="color: #1A1A1A; text-decoration: none;">${escapeEmailHtml(opts.title)}</a>
        </h2>
        <p style="color: #6B7280; font-size: 14px; font-weight: bold; text-transform: uppercase;">By ${escapeEmailHtml(opts.byline)}</p>
        ${opts.heroHtml}
        <p style="font-size: 16px; line-height: 1.6; color: #444;">${escapeEmailHtml(opts.excerpt)}</p>
        <div style="margin-top: 25px;">
          <a href="${articleHrefAttr}" style="display: inline-block; background-color: #1B2253; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 4px; font-weight: bold;">Read Full Article</a>
        </div>
        ${opts.pastPostsHtml}
        ${donateHtml}
        ${newsletterEmailFooter(opts.origin)}
      </div>`;
}

export function renderVideoBroadcastEmailHtml(opts: {
  origin: string;
  title: string;
  excerpt: string;
  videoHref: string;
  thumbHtml: string;
  slug: string;
}): string {
  const videoHrefAttr = escapeEmailHtml(opts.videoHref);
  return `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; color: #1A1A1A;">
        <div style="text-align: center; margin-bottom: 30px;">
          <h1 style="color: #1B2253; font-family: Georgia, serif; font-size: 32px; letter-spacing: -0.05em; text-transform: uppercase;">The Cougar Chronicle</h1>
        </div>
        <p style="color: #6B7280; font-size: 12px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.05em;">New Video</p>
        <h2 style="font-family: Georgia, serif; font-size: 24px; color: #1A1A1A; line-height: 1.3;">
          <a href="${videoHrefAttr}" style="color: #1A1A1A; text-decoration: none;">${escapeEmailHtml(opts.title)}</a>
        </h2>
        ${opts.thumbHtml}
        <p style="font-size: 16px; line-height: 1.6; color: #444;">${escapeEmailHtml(opts.excerpt)}</p>
        <div style="margin-top: 25px;">
          <a href="${videoHrefAttr}" style="display: inline-block; background-color: #1B2253; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 4px; font-weight: bold;">Watch Video</a>
        </div>
        ${newsletterDonateHtml({ origin: opts.origin, campaign: 'new_video', sourceDetail: opts.slug })}
        ${newsletterEmailFooter(opts.origin)}
      </div>`;
}

export function renderWelcomeEmailHtml(opts: {
  origin: string;
  greeting: string;
  recentPostsHtml: string;
  prefsUrl: string;
  unsubscribeUrl: string;
  accountUrl: string;
  year?: number;
}): string {
  const year = opts.year ?? new Date().getFullYear();
  const support = newsletterDonateHtml({ origin: opts.origin, campaign: 'welcome' });
  return `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
            <div style="background-color: #1e2b4d; padding: 30px 20px; text-align: center;">
              <h1 style="color: #ffffff; font-family: 'Cormorant Garamond', Georgia, serif; margin: 0; font-size: 28px; font-weight: 400; letter-spacing: 0.5px;">The Cougar Chronicle</h1>
              <p style="color: #94a3b8; margin: 5px 0 0 0; font-size: 12px; text-transform: uppercase; letter-spacing: 1px;">Conservative News & Opinion</p>
            </div>
            <div style="padding: 30px 20px;">
              <h2 style="color: #0f172a; font-family: Georgia, serif; font-size: 22px; margin-top: 0;">Welcome to The Cougar Chronicle</h2>
              <p style="color: #334155; font-size: 16px; line-height: 1.6;">${escapeEmailHtml(opts.greeting)}</p>
              <p style="color: #334155; font-size: 16px; line-height: 1.6;">Thank you for subscribing to The Cougar Chronicle. You've joined a growing community dedicated to faithful, conservative reporting at BYU.</p>
              ${opts.recentPostsHtml}
              ${support}
            </div>
            <div style="background-color: #f1f5f9; padding: 20px; text-align: center; border-top: 1px solid #e2e8f0;">
              <p style="font-size: 12px; color: #64748b; margin: 0 0 10px 0;">&copy; ${year} The Cougar Chronicle. All rights reserved.</p>
              <p style="font-size: 12px; color: #64748b; margin: 0;">
                <a href="${escapeEmailHtml(opts.prefsUrl)}" style="color: #1e2b4d; text-decoration: underline;">Update preferences</a>
                &nbsp;·&nbsp;
                <a href="${escapeEmailHtml(opts.unsubscribeUrl)}" style="color: #1e2b4d; text-decoration: underline;">Unsubscribe</a>
                &nbsp;·&nbsp;
                <a href="${escapeEmailHtml(opts.accountUrl)}" style="color: #1e2b4d; text-decoration: underline;">View account</a>
              </p>
            </div>
          </div>
        `;
}

/** Password reset. No support block. */
export function passwordResetEmailHtml(resetUrl: string): string {
  return `
          <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 5px;">
            <h2 style="color: #1B2253;">Password Reset Request</h2>
            <p>We received a request to reset the password for your Cougar Chronicle account.</p>
            <p>Click the secure link below to choose a new password. This link will expire in 1 hour.</p>
            <a href="${resetUrl}" style="display: inline-block; padding: 10px 20px; background-color: #1B2253; color: white; text-decoration: none; border-radius: 5px; margin-top: 15px;">Reset My Password</a>
            <p style="margin-top: 25px; font-size: 12px; color: #666;">If the button doesn't work, copy and paste this link into your browser:<br/>${resetUrl}</p>
            <p style="margin-top: 25px; font-size: 12px; color: #666;">If you did not request this, please ignore this email.</p>
          </div>
        `;
}

/** Author publication notice. No support block. */
export function authorPublicationNoticeHtml(title: string, articlePath: string): string {
  return `<p>Congratulations! Your post "<strong>${title}</strong>" has been published.</p><p><a href="https://thecougarchronicle.com${articlePath}">View it live here</a></p>`;
}

/** Magic link for a purchased article. No support block. */
export function articlePurchaseEmailHtml(articleLink: string): string {
  return `<p>Thank you for purchasing this article!</p><p><a href="${articleLink}">Read your article</a></p>`;
}

/** Signed preference link. No support block. */
export function preferenceLinkEmailHtml(url: string): string {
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

/** One-time account sign-in link. No support block. */
export function accountSignInEmailHtml(url: string): string {
  const href = escapeEmailHtml(url);
  return `
            <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto; color: #1A1A1A;">
              <h1 style="color: #1B2253; font-family: Georgia, serif; font-size: 28px;">The Cougar Chronicle</h1>
              <p>This sign-in link expires in 15 minutes and works once. Open it, then choose Continue.</p>
              <p><a href="${href}" style="display: inline-block; background: #1B2253; color: #fff; text-decoration: none; padding: 12px 20px; border-radius: 4px; font-weight: bold;">Continue</a></p>
              <p style="font-size: 12px; color: #666;">If you did not ask for this, you can ignore it.</p>
            </div>
          `;
}
