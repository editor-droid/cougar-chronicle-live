import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { getArticleUrl } from '@/lib/routes';
import prisma from '@/lib/prisma';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import {
  escapeEmailHtml,
  getResend,
  isResendConfigured,
  isValidEmail,
  NEWSLETTER_FROM,
  newsletterHeroImageHtml,
  sendOneEmail,
} from '@/lib/email';
import {
  broadcastContactProperties,
  emailTokenSecret,
  LONG_LINK_TTL_MS,
  preferencePageUrl,
  signEmailToken,
} from '@/lib/email-tokens';

const AUDIENCE_ID = process.env.RESEND_AUDIENCE_ID || '993e7864-bb3a-4543-a437-a7848b030657';

const PRIVATE_NO_STORE = { 'Cache-Control': 'private, no-store' };

/** next-auth v5 session cookie. Absent for almost every public reader. */
function hasSessionCookie(cookieHeader: string | null): boolean {
  if (!cookieHeader) return false;
  return /(?:^|;\s*)(?:__Secure-)?authjs\.session-token(?:\.\d+)?=/.test(cookieHeader);
}

/**
 * Whether the logged-in reader is already an active newsletter subscriber.
 * Anonymous requests skip auth and the database. Does not send email.
 */
export async function GET(req: Request) {
  if (!hasSessionCookie(req.headers.get('cookie'))) {
    return NextResponse.json({ subscribed: false }, { headers: PRIVATE_NO_STORE });
  }

  try {
    const session = await auth();
    const email = session?.user?.email?.trim();
    if (!email) {
      return NextResponse.json({ subscribed: false }, { headers: PRIVATE_NO_STORE });
    }
    const row = await prisma.subscriber.findFirst({
      where: {
        isActive: true,
        email: { equals: email, mode: 'insensitive' },
      },
      select: { id: true },
    });
    return NextResponse.json({ subscribed: Boolean(row) }, { headers: PRIVATE_NO_STORE });
  } catch (error) {
    console.error('newsletter status', error);
    return NextResponse.json({ subscribed: false }, { headers: PRIVATE_NO_STORE });
  }
}

async function parseBody(req: Request): Promise<{
  email?: string;
  name?: string;
  website?: string;
  isForm: boolean;
}> {
  const contentType = req.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const json = await req.json();
    return {
      email: json.email,
      name: json.name,
      website: json.website,
      isForm: false,
    };
  }
  const form = await req.formData();
  return {
    email: String(form.get('email') || ''),
    name: String(form.get('name') || ''),
    website: String(form.get('website') || ''),
    isForm: true,
  };
}

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    const { success } = rateLimit(`subscribe:${ip}`, 20, 60 * 1000);
    if (!success) {
      return NextResponse.json({ error: 'Too many requests. Please try again later.' }, { status: 429 });
    }

    const { email: rawEmail, name, website, isForm } = await parseBody(req);

    if (website && website.trim() !== '') {
      console.log('Bot detected via honeypot on subscribe from', ip);
      return NextResponse.json({ success: true, message: 'Subscribed successfully' });
    }

    if (!rawEmail) {
      return NextResponse.json({ error: 'Email is required' }, { status: 400 });
    }

    const email = String(rawEmail).trim();

    if (!isValidEmail(email)) {
      return NextResponse.json({ error: 'Please enter a valid email address' }, { status: 400 });
    }

    if (email.toLowerCase().includes('cougarchronicle')) {
      return NextResponse.json({ error: 'Invalid email' }, { status: 400 });
    }

    let savedSubscriber: { id: string; email: string; tokenVersion: number } | null = null;
    try {
      savedSubscriber = await prisma.subscriber.upsert({
        where: { email },
        update: { isActive: true, name: name || undefined },
        create: { email, name: name || null },
        select: { id: true, email: true, tokenVersion: true },
      });
    } catch (dbError) {
      console.error('Database connection error during subscription:', dbError);
    }

    // Audience write is best-effort. Send-only API keys 401 here — never block the welcome email.
    if (isResendConfigured()) {
      try {
        const resend = getResend();
        const originForLinks =
          req.headers.get('origin') || process.env.NEXTAUTH_URL || 'https://thecougarchronicle.com';
        const contactProperties = savedSubscriber
          ? broadcastContactProperties(savedSubscriber, originForLinks, emailTokenSecret())
          : null;
        const contactPayload = {
          email,
          firstName: name || undefined,
          unsubscribed: false,
          audienceId: AUDIENCE_ID,
          ...(contactProperties ? { properties: contactProperties } : {}),
        };
        const contactRes = await resend.contacts.create(contactPayload);
        if (contactRes.error) {
          console.error('Resend contact create error:', contactRes.error);
          const updateRes = await resend.contacts.update(contactPayload);
          if (updateRes.error) {
            console.error('Resend contact update error:', updateRes.error);
          }
        }
      } catch (audienceErr) {
        console.error('Resend audience sync failed (continuing to welcome email):', audienceErr);
      }
    }

    if (isResendConfigured()) {
      const origin =
        req.headers.get('origin') || process.env.NEXTAUTH_URL || 'https://thecougarchronicle.com';
      const secret = emailTokenSecret();
      const prefsToken =
        savedSubscriber && secret
          ? signEmailToken({
              purpose: 'prefs',
              subscriberId: savedSubscriber.id,
              tokenVersion: savedSubscriber.tokenVersion,
              email: savedSubscriber.email,
              secret,
              ttlMs: LONG_LINK_TTL_MS,
            })
          : null;
      const unsubToken =
        savedSubscriber && secret
          ? signEmailToken({
              purpose: 'unsubscribe',
              subscriberId: savedSubscriber.id,
              tokenVersion: savedSubscriber.tokenVersion,
              email: savedSubscriber.email,
              secret,
              ttlMs: LONG_LINK_TTL_MS,
            })
          : null;
      const prefsUrl = escapeEmailHtml(
        prefsToken ? preferencePageUrl(origin, prefsToken) : `${origin}/email-preferences`,
      );
      const unsubUrl = escapeEmailHtml(
        unsubToken ? preferencePageUrl(origin, unsubToken) : `${origin}/email-preferences`,
      );
      const accountUrl = escapeEmailHtml(`${origin}/view-account`);
      const greeting = name ? `Hi ${name},` : 'Hello,';

      let recentPostsHtml = '';
      try {
        const recentPosts = await prisma.post.findMany({
          where: { state: 'PUBLISHED' },
          orderBy: { publishedAt: { sort: 'desc', nulls: 'last' } },
          take: 3,
        });

        if (recentPosts.length > 0) {
          recentPostsHtml = `
            <div style="margin-top: 30px; border-top: 2px solid #eaeaea; padding-top: 20px;">
              <h3 style="color: #1e293b; font-family: Georgia, serif; font-size: 18px; margin-bottom: 15px;">Catch up on our latest stories:</h3>
              ${recentPosts
                .map(
                  (post) => `
                <div style="margin-bottom: 20px; padding-bottom: 20px; border-bottom: 1px solid #f1f5f9;">
                  ${newsletterHeroImageHtml({
                    src: post.imageUrl,
                    href: `${origin}${getArticleUrl(post)}`,
                    alt: post.featuredImageAlt || post.title,
                    origin,
                  })}
                  <a href="${origin}${getArticleUrl(post)}" style="text-decoration: none; color: #0f172a; font-family: Georgia, serif; font-size: 16px; font-weight: bold; display: block; margin-bottom: 5px;">${post.title}</a>
                  <p style="color: #475569; font-size: 14px; margin: 0;">${post.content ? post.content.replace(/<[^>]*>?/gm, '').substring(0, 100) + '...' : 'Read our latest article.'}</p>
                </div>
              `
                )
                .join('')}
            </div>
          `;
        }
      } catch (err) {
        console.error('Failed to fetch recent posts for email:', err);
      }

      const emailRes = await sendOneEmail({
        from: NEWSLETTER_FROM,
        to: email,
        subject: 'Welcome to The Cougar Chronicle',
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
            <div style="background-color: #1e2b4d; padding: 30px 20px; text-align: center;">
              <h1 style="color: #ffffff; font-family: 'Cormorant Garamond', Georgia, serif; margin: 0; font-size: 28px; font-weight: 400; letter-spacing: 0.5px;">The Cougar Chronicle</h1>
              <p style="color: #94a3b8; margin: 5px 0 0 0; font-size: 12px; text-transform: uppercase; letter-spacing: 1px;">Conservative News & Opinion</p>
            </div>
            <div style="padding: 30px 20px;">
              <h2 style="color: #0f172a; font-family: Georgia, serif; font-size: 22px; margin-top: 0;">Welcome to The Cougar Chronicle</h2>
              <p style="color: #334155; font-size: 16px; line-height: 1.6;">${greeting}</p>
              <p style="color: #334155; font-size: 16px; line-height: 1.6;">Thank you for subscribing to The Cougar Chronicle. You've joined a growing community dedicated to faithful, conservative reporting at BYU.</p>
              ${recentPostsHtml}
              <div style="margin-top: 30px; background-color: #f8fafc; padding: 20px; border-radius: 6px; text-align: center;">
                <p style="color: #334155; font-size: 14px; margin: 0;"><strong>Support our mission:</strong> We rely on readers like you to keep independent journalism alive on campus.</p>
                <a href="${origin}/donate" style="display: inline-block; background-color: #1e2b4d; color: #ffffff; text-decoration: none; padding: 10px 20px; border-radius: 4px; font-weight: bold; margin-top: 15px; font-size: 14px;">Donate Today</a>
              </div>
            </div>
            <div style="background-color: #f1f5f9; padding: 20px; text-align: center; border-top: 1px solid #e2e8f0;">
              <p style="font-size: 12px; color: #64748b; margin: 0 0 10px 0;">&copy; ${new Date().getFullYear()} The Cougar Chronicle. All rights reserved.</p>
              <p style="font-size: 12px; color: #64748b; margin: 0;">
                <a href="${prefsUrl}" style="color: #1e2b4d; text-decoration: underline;">Update preferences</a>
                &nbsp;·&nbsp;
                <a href="${unsubUrl}" style="color: #1e2b4d; text-decoration: underline;">Unsubscribe</a>
                &nbsp;·&nbsp;
                <a href="${accountUrl}" style="color: #1e2b4d; text-decoration: underline;">View account</a>
              </p>
            </div>
          </div>
        `,
      });

      if (!emailRes.ok) {
        console.error('Welcome email failed after subscribe:', emailRes.error);
        // Subscriber is already in the DB — do not fail the signup.
      }
    }

    if (isForm) {
      const origin =
        req.headers.get('origin') || process.env.NEXTAUTH_URL || 'https://thecougarchronicle.com';
      return NextResponse.redirect(new URL('/?subscribed=1', origin), 303);
    }

    return NextResponse.json({ success: true, message: 'Subscribed successfully' });
  } catch (error) {
    console.error('Subscription error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
