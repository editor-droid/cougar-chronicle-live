import type { Metadata } from 'next';
import prisma from '@/lib/prisma';
import { PREFERENCE_LINK_ACK } from '@/lib/email-link-ack';
import {
  emailTokenSecret,
  signEmailToken,
  subscriberBindingOk,
  verifyEmailToken,
} from '@/lib/email-tokens';
import type { SubscriberPrefs } from '@/lib/subscriber-prefs';
import { requestPreferenceLink, saveEmailPreferences, unsubscribeFromPreferences } from './actions';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Email preferences',
  description: 'Choose which Cougar Chronicle emails you receive.',
  robots: { index: false, follow: false },
};

const TOPICS: Array<[keyof SubscriberPrefs, string]> = [
  ['wantsNews', 'News'],
  ['wantsCampus', 'Campus'],
  ['wantsPolitics', 'Politics'],
  ['wantsFaith', 'Faith & Religion'],
  ['wantsSports', 'Sports'],
  ['wantsOpinion', 'Opinion & Editorial'],
  ['wantsVideos', 'New Videos'],
];

const CADENCE: Array<[keyof SubscriberPrefs, string]> = [
  ['wantsDigest', 'Weekly digest'],
  ['wantsInstant', 'Email me as soon as a story publishes'],
  ['wantsBreaking', 'Breaking alerts by email'],
];

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] || '';
  return value || '';
}

function box(name: keyof SubscriberPrefs, label: string, checked: boolean) {
  return (
    <label key={name} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', cursor: 'pointer' }}>
      <input type="checkbox" name={name} defaultChecked={checked} style={{ width: '1.2rem', height: '1.2rem' }} />
      <span className="font-sans font-medium">{label}</span>
    </label>
  );
}

export default async function EmailPreferencesPage(props: {
  searchParams: Promise<{
    token?: string | string[];
    sent?: string | string[];
    saved?: string | string[];
    error?: string | string[];
    done?: string | string[];
  }>;
}) {
  const params = await props.searchParams;
  const token = first(params.token);
  const sent = first(params.sent) === '1';
  const saved = first(params.saved) === '1';
  const invalid = first(params.error) === 'invalid';
  const unsubscribed = first(params.done) === 'unsubscribed';
  const secret = emailTokenSecret();

  let form: { prefsToken: string; unsubToken: string; prefs: SubscriberPrefs } | null = null;
  if (token && secret) {
    const asPrefs = verifyEmailToken(token, secret, 'prefs');
    const verified = asPrefs.ok ? asPrefs : verifyEmailToken(token, secret, 'unsubscribe');
    if (verified.ok) {
      const subscriber = await prisma.subscriber.findUnique({ where: { id: verified.subscriberId } });
      if (subscriber && subscriberBindingOk(subscriber, verified)) {
        const remaining = Math.max(60_000, verified.expiresAt - Date.now());
        const shared = {
          subscriberId: subscriber.id,
          tokenVersion: subscriber.tokenVersion,
          email: subscriber.email,
          secret,
          ttlMs: remaining,
        };
        const prefsToken =
          verified.purpose === 'prefs'
            ? token
            : signEmailToken({ ...shared, purpose: 'prefs' });
        const unsubToken =
          verified.purpose === 'unsubscribe'
            ? token
            : signEmailToken({ ...shared, purpose: 'unsubscribe' });
        if (prefsToken && unsubToken) {
          form = {
            prefsToken,
            unsubToken,
            prefs: {
              wantsNews: subscriber.wantsNews,
              wantsCampus: subscriber.wantsCampus,
              wantsPolitics: subscriber.wantsPolitics,
              wantsFaith: subscriber.wantsFaith,
              wantsSports: subscriber.wantsSports,
              wantsOpinion: subscriber.wantsOpinion,
              wantsVideos: subscriber.wantsVideos,
              wantsDigest: subscriber.wantsDigest,
              wantsInstant: subscriber.wantsInstant,
              wantsBreaking: subscriber.wantsBreaking,
            },
          };
        }
      }
    }
  }

  return (
    <div className="container animate-fade-in" style={{ maxWidth: '640px', marginTop: '2rem', marginBottom: '6rem' }}>
      <h1 className="font-serif" style={{ fontSize: '2.25rem', marginBottom: '0.5rem' }}>Email preferences</h1>
      <p className="font-sans text-muted" style={{ marginBottom: '1.5rem' }}>
        Choose the stories and the pace. Nothing changes until you save.
      </p>

      {sent && (
        <p className="font-sans" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '0.5rem', padding: '1rem', marginBottom: '1.5rem' }}>
          {PREFERENCE_LINK_ACK}
        </p>
      )}
      {saved && form && (
        <p className="font-sans" style={{ color: '#15803d', marginBottom: '1rem' }}>Preferences saved.</p>
      )}
      {unsubscribed && (
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '0.5rem', padding: '1.25rem', marginBottom: '1.5rem' }}>
          <h2 className="font-serif" style={{ fontSize: '1.5rem', marginBottom: '0.5rem' }}>You are unsubscribed</h2>
          <p className="font-sans text-muted">
            You will not get Cougar Chronicle emails. To pick categories again, request a new link on this page. You do not need to sign in.
          </p>
        </div>
      )}
      {(invalid || (token && !form)) && !unsubscribed && (
        <p className="font-sans" style={{ marginBottom: '1rem' }}>
          That link is invalid or expired. Enter your email and we will send a new one.
        </p>
      )}

      {form && (
        <div style={{ backgroundColor: 'var(--surface)', padding: '1.5rem', borderRadius: '0.5rem', border: '1px solid var(--border)', marginBottom: '1.5rem' }}>
          <form action={saveEmailPreferences} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <input type="hidden" name="token" value={form.prefsToken} />
            {TOPICS.map(([name, label]) => box(name, label, form.prefs[name]))}
            <div style={{ marginTop: '0.5rem', borderTop: '1px solid var(--border)', paddingTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <p className="font-sans text-sm font-bold" style={{ margin: 0 }}>How often</p>
              {CADENCE.map(([name, label]) => box(name, label, form.prefs[name]))}
            </div>
            <button type="submit" className="btn btn-primary font-sans text-sm" style={{ alignSelf: 'flex-start' }}>
              Save preferences
            </button>
          </form>
          <form action={unsubscribeFromPreferences} style={{ marginTop: '1.25rem', borderTop: '1px solid var(--border)', paddingTop: '1rem' }}>
            <input type="hidden" name="token" value={form.unsubToken} />
            <button type="submit" className="btn btn-secondary font-sans text-sm">
              Unsubscribe from all
            </button>
          </form>
        </div>
      )}

      {!form && (
        <div style={{ backgroundColor: 'var(--surface)', padding: '1.5rem', borderRadius: '0.5rem', border: '1px solid var(--border)' }}>
          <form action={requestPreferenceLink} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <label className="font-sans text-sm" style={{ fontWeight: 600 }}>
              Email address
              <input type="email" name="email" required autoComplete="email" placeholder="you@example.com" style={{ display: 'block', width: '100%', marginTop: '0.5rem' }} />
            </label>
            <button type="submit" className="btn btn-primary font-sans text-sm" style={{ alignSelf: 'flex-start' }}>
              Email me a link
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
