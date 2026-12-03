import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  accountSignInEmailHtml,
  articlePurchaseEmailHtml,
  authorPublicationNoticeHtml,
  NEWSLETTER_SUPPORT_MARKER,
  newsletterDonateHtml,
  newsletterEmailFooter,
  passwordResetEmailHtml,
  preferenceLinkEmailHtml,
  renderDigestEmailHtml,
  renderPostBroadcastEmailHtml,
  renderVideoBroadcastEmailHtml,
  renderWelcomeEmailHtml,
} from './email';
import { isAugustFundraiserWindow, MEMBERSHIP_BENEFITS } from './membership-constants';

const ORIGIN = 'https://thecougarchronicle.com';

function hrefs(html: string): string[] {
  return [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
}

function supportHrefs(html: string): string[] {
  return hrefs(html).filter(
    (href) => href.includes('/donate') || href.includes('/fundraiser') || href.includes('/membership')
  );
}

function assertCampaign(html: string, campaign: string) {
  const links = [...new Set(supportHrefs(html))];
  const donatePath = isAugustFundraiserWindow() ? '/fundraiser' : '/donate';
  const donate = links.filter((href) => href.includes(donatePath));
  const member = links.filter((href) => href.includes('/membership'));
  assert.equal(donate.length, 1);
  assert.equal(member.length, 1);
  // Outlook VML and the HTML anchor share one donate URL.
  assert.equal(supportHrefs(html).filter((href) => href === donate[0]).length, 2);
  for (const href of links) {
    const url = new URL(href);
    assert.equal(url.searchParams.get('utm_source'), 'newsletter');
    assert.equal(url.searchParams.get('utm_medium'), 'email');
    assert.equal(url.searchParams.get('utm_campaign'), campaign);
  }
  assert.equal(new URL(donate[0]).searchParams.get('from'), 'newsletter');
  assert.equal(new URL(donate[0]).searchParams.get('amount'), null);
  assert.equal(html.split(NEWSLETTER_SUPPORT_MARKER).length - 1, 1);
  assert.match(html, /Independent journalism at BYU\. Funded by readers\./);
  assert.match(html, /not funded by BYU administration/);
  assert.match(html, />Donate</);
  assert.match(html, /bgcolor="#1B2253"/);
  assert.match(html, /<v:roundrect/);
  assert.match(html, /prefers-color-scheme:\s*dark/);
  assert.match(html, />Become a Member<\/a>/);
  for (const benefit of MEMBERSHIP_BENEFITS) {
    assert.ok(html.includes(benefit), benefit);
  }
  assert.doesNotMatch(html, /\$10|\$25|\$50|\$100|Other amount/);
}

const post = {
  origin: ORIGIN,
  title: 'Campus honor code hearing draws a crowd',
  byline: 'Ada Lovelace',
  excerpt: 'Students filled the hall to hear the latest reporting.',
  articleHref: `${ORIGIN}/article/honor-code-hearing?utm_source=newsletter&utm_medium=email&utm_campaign=new-post`,
  heroHtml: '',
  pastPostsHtml: '<p>Recent: Y Mountain lights</p>',
  slug: 'honor-code-hearing',
};

describe('subscriber support block', () => {
  it('uses newsletter UTMs on the donate button and the membership link', () => {
    for (const campaign of ['new_post', 'digest', 'welcome'] as const) {
      const html = newsletterDonateHtml({
        origin: ORIGIN,
        campaign,
        sourceDetail: campaign === 'digest' ? 'weekly-digest' : 'honor-code-hearing',
      });
      assertCampaign(html, campaign);
      if (campaign !== 'welcome') {
        assert.equal(new URL(supportHrefs(html)[0]).searchParams.get('article') !== null, true);
      }
    }
  });

  it('is in the new-post broadcast once, after the story and before the footer', () => {
    const html = renderPostBroadcastEmailHtml({ ...post, showDonateCta: true });
    assertCampaign(html, 'new_post');
    const story = html.indexOf('Read Full Article');
    const related = html.indexOf('Y Mountain lights');
    const block = html.indexOf(NEWSLETTER_SUPPORT_MARKER);
    const footer = html.indexOf('You are receiving this email');
    assert.ok(story < related && related < block && block < footer);
    assert.equal(new URL(supportHrefs(html).find((href) => href.includes('from=newsletter'))!).searchParams.get('article'), 'honor-code-hearing');
  });

  it('stays out of a new-post email when showDonateCta is false', () => {
    const html = renderPostBroadcastEmailHtml({ ...post, showDonateCta: false });
    assert.equal(html.includes(NEWSLETTER_SUPPORT_MARKER), false);
    assert.equal(html.includes('Become a Member'), false);
    assert.equal(supportHrefs(html).length, 0);
    assert.match(html, /Read Full Article/);
    assert.match(html, /Unsubscribe/);
  });

  it('is in the digest once after the top stories', () => {
    const posts = [1, 2, 3, 4, 5].map((n) => ({
      href: `${ORIGIN}/article/story-${n}`,
      title: `Story ${n}`,
    }));
    const html = renderDigestEmailHtml({
      origin: ORIGIN,
      posts,
      videos: [{ href: `${ORIGIN}/videos/week`, title: 'Week in video', meta: 'Video' }],
    });
    assertCampaign(html, 'digest');
    const block = html.indexOf(NEWSLETTER_SUPPORT_MARKER);
    assert.ok(html.indexOf('Story 3') < block);
    assert.ok(block < html.indexOf('Story 4'));
    assert.ok(block < html.indexOf('Week in video'));
    assert.equal(html.split('Become a Member — $48/year</a>').length - 1, 0);
  });

  it('is in a video-only digest after the first video', () => {
    const html = renderDigestEmailHtml({
      origin: ORIGIN,
      posts: [],
      videos: [
        { href: `${ORIGIN}/videos/one`, title: 'First video' },
        { href: `${ORIGIN}/videos/two`, title: 'Second video' },
      ],
    });
    const block = html.indexOf(NEWSLETTER_SUPPORT_MARKER);
    assert.equal(html.split(NEWSLETTER_SUPPORT_MARKER).length - 1, 1);
    assert.ok(html.indexOf('First video') < block);
    assert.ok(block < html.indexOf('Second video'));
    assert.equal(html.split('>Videos<').length - 1, 1);
  });

  it('is in the welcome email once, after stories and before preferences', () => {
    const html = renderWelcomeEmailHtml({
      origin: ORIGIN,
      greeting: 'Hi Ada,',
      recentPostsHtml: '<p>Catch up on our latest stories</p>',
      prefsUrl: `${ORIGIN}/email-preferences?token=prefs`,
      unsubscribeUrl: `${ORIGIN}/email-preferences?token=unsub`,
      accountUrl: `${ORIGIN}/view-account`,
      year: 2026,
    });
    assertCampaign(html, 'welcome');
    const block = html.indexOf(NEWSLETTER_SUPPORT_MARKER);
    assert.ok(html.indexOf('Catch up on our latest stories') < block);
    assert.ok(block < html.indexOf('Update preferences'));
    assert.match(html, /token=prefs/);
    assert.doesNotMatch(html, /Donate Today/);
  });

  it('is in the video broadcast', () => {
    const html = renderVideoBroadcastEmailHtml({
      origin: ORIGIN,
      title: 'Walk to the Maeser Building',
      excerpt: 'A short campus film.',
      videoHref: `${ORIGIN}/videos/maeser`,
      thumbHtml: '',
      slug: 'maeser',
    });
    assertCampaign(html, 'new_video');
    const block = html.indexOf(NEWSLETTER_SUPPORT_MARKER);
    assert.ok(html.indexOf('Watch Video') < block);
    assert.ok(block < html.indexOf('You are receiving this email'));
  });

  it('is absent from the footer and from transactional mail', () => {
    const transactional = [
      newsletterEmailFooter(ORIGIN),
      newsletterEmailFooter(ORIGIN, {
        prefsUrl: `${ORIGIN}/email-preferences?token=prefs`,
        unsubscribeUrl: `${ORIGIN}/email-preferences?token=unsub`,
      }),
      passwordResetEmailHtml(`${ORIGIN}/reset-password?token=abc&email=reader%40example.com`),
      authorPublicationNoticeHtml('A story', '/article/a-story'),
      articlePurchaseEmailHtml(`${ORIGIN}/api/verify-token?token=abc`),
      preferenceLinkEmailHtml(`${ORIGIN}/email-preferences?token=prefs`),
      accountSignInEmailHtml(`${ORIGIN}/view-account/open?token=once`),
    ];
    for (const html of transactional) {
      assert.equal(html.includes(NEWSLETTER_SUPPORT_MARKER), false);
      assert.equal(html.includes('utm_campaign'), false);
      assert.equal(supportHrefs(html).length, 0);
    }
  });
});
