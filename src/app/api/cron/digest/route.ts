import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getArticleUrl } from '@/lib/routes';
import {
  isMarketingConfigured,
  isValidEmail,
  renderDigestEmailHtml,
  withUtm,
} from '@/lib/email';
import { segmentNameForDigest } from '@/lib/marketing-segments';
import { sendMarketingBroadcast } from '@/lib/resend-marketing';
import { contactPropertiesForSubscribers } from '@/lib/email-tokens';
import { digestAudienceMask, subscriberMatchesPost } from '@/lib/subscriber-prefs';
import { emailVideoThumbnailUrl } from '@/lib/videos';
import { isCronAuthorized } from '@/lib/cron-auth';

export const dynamic = 'force-dynamic';

/** Weekly digest for subscribers with wantsDigest (and not instant-only). */
export async function GET(request: Request) {
  if (!isCronAuthorized(request.headers.get('authorization'), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const posts = await prisma.post.findMany({
      where: {
        state: 'PUBLISHED',
        publishedAt: { gte: since, lte: new Date() },
      },
      orderBy: { publishedAt: 'desc' },
      take: 12,
      include: { author: true },
    });

    const videos = await prisma.video.findMany({
      where: { isActive: true, publishedAt: { gte: since } },
      orderBy: { publishedAt: 'desc' },
      take: 4,
    });

    if (posts.length === 0 && videos.length === 0) {
      return NextResponse.json({ success: true, message: 'Nothing new this week.' });
    }

    const subscribers = await prisma.subscriber.findMany({
      where: { isActive: true, wantsDigest: true },
      select: {
        id: true,
        email: true,
        tokenVersion: true,
        wantsNews: true,
        wantsCampus: true,
        wantsPolitics: true,
        wantsFaith: true,
        wantsSports: true,
        wantsOpinion: true,
        wantsVideos: true,
      },
    });

    const origin = process.env.NEXTAUTH_URL || 'https://thecougarchronicle.com';
    if (!isMarketingConfigured()) {
      return NextResponse.json({ error: 'Resend marketing is not configured' }, { status: 500 });
    }

    const groups = new Map<number, typeof subscribers>();
    for (const sub of subscribers) {
      if (!isValidEmail(sub.email)) continue;
      const mask = digestAudienceMask(sub);
      const list = groups.get(mask);
      if (list) list.push(sub);
      else groups.set(mask, [sub]);
    }

    let sent = 0;
    let restricted = false;
    const day = new Date().toISOString().slice(0, 10);
    for (const [mask, subs] of groups) {
      if (restricted) break;
      const sample = subs[0];
      const filtered = posts.filter((p) => subscriberMatchesPost(sample, p));
      const vidList = sample.wantsVideos ? videos : [];
      if (filtered.length === 0 && vidList.length === 0) continue;

      const html = renderDigestEmailHtml({
        origin,
        posts: filtered.map((p) => ({
          href: withUtm(`${origin}${getArticleUrl(p)}`, {
            source: 'newsletter',
            medium: 'email',
            campaign: 'weekly-digest',
          }),
          title: p.title,
          meta: `${p.category}${p.isBreaking ? ' · Breaking' : ''}`,
          imageSrc: p.imageUrl,
          imageAlt: p.featuredImageAlt || p.title,
        })),
        videos: vidList.map((v) => ({
          href: withUtm(`${origin}/videos/${v.slug}`, {
            source: 'newsletter',
            medium: 'email',
            campaign: 'weekly-digest',
          }),
          title: v.title,
          meta: 'Video',
          imageSrc: emailVideoThumbnailUrl(v),
          imageAlt: v.title,
        })),
      });

      const result = await sendMarketingBroadcast({
        segmentName: segmentNameForDigest(mask),
        emails: subs.map((s) => s.email),
        contactProperties: contactPropertiesForSubscribers(subs, origin),
        subject: 'This week at The Cougar Chronicle',
        html,
        name: `Weekly digest ${day} ${mask}`,
        previewText: 'This week at The Cougar Chronicle',
        idempotencyKey: `digest-${day}-${mask}`,
      });
      if (result.ok) sent += result.recipients;
      else if (result.restricted) restricted = true;
      else console.error('Digest fail', mask, result.error);
    }

    if (restricted && sent === 0) {
      return NextResponse.json(
        { error: 'Resend key cannot send marketing broadcasts' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, posts: posts.length, sent });
  } catch (e) {
    console.error('Digest cron failed', e);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
