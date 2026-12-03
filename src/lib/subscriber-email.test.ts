import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { newsletterEmailFooter } from './email';
import { ACCOUNT_LINK_ACK, PREFERENCE_LINK_ACK, accountLinkPlan, preferenceLinkPlan } from './email-link-ack';
import {
  LONG_LINK_TTL_MS,
  LOGIN_LINK_TTL_MS,
  PREFS_LINK_TTL_MS,
  broadcastContactProperties,
  emailHashMatches,
  signEmailToken,
  subscriberBindingOk,
  verifyEmailToken,
} from './email-tokens';
import { applyLoginLinkClaim, loginLinkClaimOutcome, loginLinkClaimWhere } from './login-link';
import { segmentNameForPost } from './marketing-segments';
import {
  digestAudienceMask,
  subscriberListWhereForPost,
  subscriberMatchesPost,
  topicPrefForPost,
} from './subscriber-prefs';

const SECRET = 'test-email-secret';
const NOW = Date.parse('2026-12-03T17:00:00.000Z');
const SUBSCRIBER = 'clsubscriber0001';

function sign(purpose: 'prefs' | 'unsubscribe' | 'login', extra: { version?: number; email?: string; ttlMs?: number; now?: number } = {}) {
  const token = signEmailToken({
    purpose,
    subscriberId: purpose === 'login' ? SUBSCRIBER : SUBSCRIBER,
    tokenVersion: extra.version ?? 3,
    email: extra.email ?? 'Reader@Example.com',
    secret: SECRET,
    now: extra.now ?? NOW,
    ttlMs: extra.ttlMs,
    nonce: purpose === 'login' ? 'nonce-1234' : undefined,
  });
  assert.ok(token);
  return token;
}

describe('story email routing', () => {
  it('sends a faith story only to the Faith list', () => {
    const post = { category: 'faith', format: 'news' };
    assert.equal(topicPrefForPost(post), 'wantsFaith');
    assert.equal(subscriberMatchesPost({ wantsFaith: true }, post), true);
    assert.equal(
      subscriberMatchesPost(
        { wantsNews: true, wantsSports: true, wantsCampus: true, wantsPolitics: true, wantsOpinion: true },
        post,
      ),
      false,
    );
    const where = subscriberListWhereForPost(post);
    assert.equal(where?.wantsFaith, true);
    assert.equal(where?.wantsSports, undefined);
    assert.equal(where?.wantsNews, undefined);
    assert.equal(segmentNameForPost(post), 'CC instant faith');
  });

  it('sends a sports story only to the Sports list', () => {
    const post = { category: 'sports', format: 'news' };
    assert.equal(topicPrefForPost(post), 'wantsSports');
    assert.equal(subscriberMatchesPost({ wantsSports: true }, post), true);
    assert.equal(subscriberMatchesPost({ wantsNews: true }, post), false);
    const where = subscriberListWhereForPost(post);
    assert.equal(where?.wantsSports, true);
    assert.equal(where?.wantsNews, undefined);
    assert.equal(segmentNameForPost(post), 'CC instant sports');
    assert.equal(digestAudienceMask({ wantsSports: true }), 64);
    assert.equal(digestAudienceMask({ wantsFaith: true }), 8);
  });

  it('still sends breaking and America 250 without a topic filter', () => {
    const breaking = { category: 'faith', format: 'news', isBreaking: true };
    assert.equal(subscriberMatchesPost({ wantsFaith: false, wantsNews: false, wantsSports: false }, breaking), true);
    const where = subscriberListWhereForPost(breaking);
    assert.ok(where);
    assert.equal(where?.wantsFaith, undefined);
    assert.equal(where?.wantsSports, undefined);
    assert.deepEqual(where?.OR, [{ wantsInstant: true }, { wantsBreaking: true }]);
    assert.equal(segmentNameForPost(breaking), 'CC breaking');

    const america = { category: 'sports', format: 'news', isAmerica250: true };
    assert.equal(subscriberMatchesPost({}, america), true);
    assert.equal(subscriberListWhereForPost(america)?.wantsSports, undefined);
    assert.equal(segmentNameForPost(america), 'CC instant all');
  });

  it('sends nothing to the subscriber list when emailSubscribers is false', () => {
    assert.equal(
      subscriberListWhereForPost({ category: 'news', format: 'news', emailSubscribers: false }),
      null,
    );
    assert.equal(
      subscriberListWhereForPost({ category: 'sports', isBreaking: true, emailSubscribers: false }),
      null,
    );
    assert.equal(subscriberListWhereForPost({ category: 'faith', format: 'news' })?.wantsFaith, true);
  });
});

describe('email tokens', () => {
  it('round-trips a preference token', () => {
    const token = sign('prefs');
    const verified = verifyEmailToken(token, SECRET, 'prefs', NOW);
    assert.equal(verified.ok, true);
    if (verified.ok) {
      assert.equal(verified.subscriberId, SUBSCRIBER);
      assert.equal(verified.tokenVersion, 3);
      assert.equal(verified.purpose, 'prefs');
      assert.equal(emailHashMatches('reader@example.com', verified.emailHash), true);
    }
  });

  it('rejects a tampered signature', () => {
    const token = sign('prefs');
    const [body, sig] = token.split('~');
    const flipped = `${body}~${sig.slice(0, -1)}${sig.endsWith('a') ? 'b' : 'a'}`;
    const verified = verifyEmailToken(flipped, SECRET, 'prefs', NOW);
    assert.equal(verified.ok, false);
    if (!verified.ok) assert.equal(verified.reason, 'bad-signature');
  });

  it('rejects a token signed with a different secret', () => {
    const verified = verifyEmailToken(sign('unsubscribe'), 'other-secret', 'unsubscribe', NOW);
    assert.equal(verified.ok, false);
    if (!verified.ok) assert.equal(verified.reason, 'bad-signature');
  });

  it('rejects an expired token', () => {
    const token = sign('prefs', { ttlMs: PREFS_LINK_TTL_MS });
    const verified = verifyEmailToken(token, SECRET, 'prefs', NOW + PREFS_LINK_TTL_MS + 1);
    assert.equal(verified.ok, false);
    if (!verified.ok) assert.equal(verified.reason, 'expired');
  });

  it('rejects a token used for a different purpose', () => {
    const prefs = sign('prefs');
    const unsub = sign('unsubscribe');
    const login = sign('login', { ttlMs: LOGIN_LINK_TTL_MS });
    assert.equal(verifyEmailToken(prefs, SECRET, 'unsubscribe', NOW).ok, false);
    assert.equal(verifyEmailToken(unsub, SECRET, 'prefs', NOW).ok, false);
    assert.equal(verifyEmailToken(login, SECRET, 'prefs', NOW).ok, false);
    assert.equal(verifyEmailToken(prefs, SECRET, 'login', NOW).ok, false);
    const wrong = verifyEmailToken(login, SECRET, 'unsubscribe', NOW);
    assert.equal(wrong.ok, false);
    if (!wrong.ok) assert.equal(wrong.reason, 'purpose');
  });

  it('fails closed when the secret is missing', () => {
    assert.equal(signEmailToken({
      purpose: 'prefs',
      subscriberId: SUBSCRIBER,
      tokenVersion: 1,
      email: 'reader@example.com',
      secret: '   ',
    }), null);
    const verified = verifyEmailToken(sign('prefs'), '', 'prefs', NOW);
    assert.equal(verified.ok, false);
    if (!verified.ok) assert.equal(verified.reason, 'secret');
  });

  it('stops matching after unsubscribe or an email change', () => {
    const token = sign('prefs', { version: 4, email: 'reader@example.com' });
    const verified = verifyEmailToken(token, SECRET, 'prefs', NOW);
    assert.equal(verified.ok, true);
    if (!verified.ok) return;
    const row = { id: SUBSCRIBER, email: 'reader@example.com', tokenVersion: 4 };
    assert.equal(subscriberBindingOk(row, verified), true);
    assert.equal(subscriberBindingOk({ ...row, tokenVersion: 5 }, verified), false);
    assert.equal(subscriberBindingOk({ ...row, email: 'other@example.com' }, verified), false);
  });

  it('keeps a year-long link alive inside its window and expires a 7-day link after that', () => {
    const mailed = sign('prefs', { ttlMs: LONG_LINK_TTL_MS });
    assert.equal(verifyEmailToken(mailed, SECRET, 'prefs', NOW + PREFS_LINK_TTL_MS + 1000).ok, true);
    const requested = sign('prefs', { ttlMs: PREFS_LINK_TTL_MS });
    assert.equal(verifyEmailToken(requested, SECRET, 'prefs', NOW + PREFS_LINK_TTL_MS + 1000).ok, false);
  });
});

describe('login links', () => {
  it('rejects a replayed login token', () => {
    const row = {
      tokenHash: 'abc',
      consumedAt: null as number | null,
      expiresAt: NOW + LOGIN_LINK_TTL_MS,
    };
    assert.equal(applyLoginLinkClaim(row, 'abc', NOW), true);
    assert.equal(applyLoginLinkClaim(row, 'abc', NOW + 1), false);
    assert.equal(loginLinkClaimOutcome(1), 'claimed');
    assert.equal(loginLinkClaimOutcome(0), 'replayed');
    assert.deepEqual(loginLinkClaimWhere('abc', new Date(NOW)), {
      tokenHash: 'abc',
      consumedAt: null,
      expiresAt: { gt: new Date(NOW) },
    });
  });

  it('rejects an expired login token before it can be claimed', () => {
    const row = { tokenHash: 'abc', consumedAt: null, expiresAt: NOW + LOGIN_LINK_TTL_MS };
    assert.equal(applyLoginLinkClaim(row, 'abc', NOW + LOGIN_LINK_TTL_MS), false);
    assert.equal(row.consumedAt, null);
  });
});

describe('preference request responses', () => {
  it('uses the same message whether or not the address is subscribed', () => {
    const known = preferenceLinkPlan({
      validEmail: true,
      rateLimited: false,
      subscriberFound: true,
      secretPresent: true,
    });
    const unknown = preferenceLinkPlan({
      validEmail: true,
      rateLimited: false,
      subscriberFound: false,
      secretPresent: true,
    });
    const limited = preferenceLinkPlan({
      validEmail: true,
      rateLimited: true,
      subscriberFound: true,
      secretPresent: true,
    });
    const noSecret = preferenceLinkPlan({
      validEmail: true,
      rateLimited: false,
      subscriberFound: true,
      secretPresent: false,
    });
    assert.equal(known.message, PREFERENCE_LINK_ACK);
    assert.equal(unknown.message, known.message);
    assert.equal(limited.message, known.message);
    assert.equal(noSecret.message, known.message);
    assert.equal(known.send, true);
    assert.equal(unknown.send, false);
    assert.equal(limited.send, false);
    assert.equal(noSecret.send, false);
  });

  it('uses the same account-link message for members, list-only subscribers, and strangers', () => {
    const member = accountLinkPlan({
      validEmail: true,
      rateLimited: false,
      subscriberFound: false,
      userFound: true,
      secretPresent: true,
    });
    const listOnly = accountLinkPlan({
      validEmail: true,
      rateLimited: false,
      subscriberFound: true,
      userFound: false,
      secretPresent: true,
    });
    const stranger = accountLinkPlan({
      validEmail: true,
      rateLimited: false,
      subscriberFound: false,
      userFound: false,
      secretPresent: true,
    });
    assert.equal(member.message, ACCOUNT_LINK_ACK);
    assert.equal(listOnly.message, member.message);
    assert.equal(stranger.message, member.message);
    assert.equal(member.send, true);
    assert.equal(listOnly.send, true);
    assert.equal(stranger.send, false);
  });
});

describe('subscriber email footer', () => {
  it('gives broadcasts personal property links and a Resend unsubscribe fallback', () => {
    const html = newsletterEmailFooter('https://thecougarchronicle.com');
    assert.match(html, /Update preferences/);
    assert.match(html, /Unsubscribe/);
    assert.match(html, /View account/);
    assert.match(html, /\{?\{\{\{prefs_url\|https:\/\/thecougarchronicle.com\/email-preferences\}\}\}/);
    assert.match(html, /\{\{\{unsub_url\|https:\/\/thecougarchronicle.com\/email-preferences\}\}\}/);
    assert.match(html, /\{\{\{RESEND_UNSUBSCRIBE_URL\}\}\}/);
    assert.match(html, /\/view-account/);
    assert.doesNotMatch(html, /unsubscribe\?email=/);
    const props = broadcastContactProperties(
      { id: SUBSCRIBER, email: 'reader@example.com', tokenVersion: 2 },
      'https://thecougarchronicle.com',
      SECRET,
      NOW,
    );
    assert.ok(props);
    assert.match(props.prefs_url, /^https:\/\/thecougarchronicle.com\/email-preferences\?token=/);
    assert.match(props.unsub_url, /^https:\/\/thecougarchronicle.com\/email-preferences\?token=/);
    assert.equal(broadcastContactProperties(
      { id: SUBSCRIBER, email: 'reader@example.com', tokenVersion: 2 },
      'https://thecougarchronicle.com',
      null,
      NOW,
    ), null);
  });

  it('puts signed urls on a per-recipient footer and does not print a bare email', () => {
    const html = newsletterEmailFooter('https://thecougarchronicle.com', {
      prefsUrl: 'https://thecougarchronicle.com/email-preferences?token=prefs-token',
      unsubscribeUrl: 'https://thecougarchronicle.com/email-preferences?token=unsub-token',
    });
    assert.match(html, /token=prefs-token/);
    assert.match(html, /token=unsub-token/);
    assert.match(html, /\/view-account/);
    assert.doesNotMatch(html, /RESEND_UNSUBSCRIBE_URL/);
    assert.doesNotMatch(html, /[?&]email=/);
  });
});
