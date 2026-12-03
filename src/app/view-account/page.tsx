import type { Metadata } from 'next';
import Link from 'next/link';
import { ACCOUNT_LINK_ACK } from '@/lib/email-link-ack';
import { requestAccountLink } from './actions';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'View account',
  description: 'Email yourself a one-time sign-in link.',
  robots: { index: false, follow: false },
};

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] || '';
  return value || '';
}

export default async function ViewAccountPage(props: {
  searchParams: Promise<{ sent?: string | string[]; error?: string | string[] }>;
}) {
  const params = await props.searchParams;
  const sent = first(params.sent) === '1';
  const invalid = first(params.error) === 'invalid';

  return (
    <div className="container animate-fade-in" style={{ maxWidth: '440px', marginTop: '2rem', marginBottom: '6rem' }}>
      <h1 className="font-serif text-center" style={{ fontSize: '2rem', marginBottom: '0.75rem' }}>View account</h1>
      <p className="font-sans text-muted text-center text-sm" style={{ marginBottom: '1.5rem' }}>
        {sent
          ? ACCOUNT_LINK_ACK
          : 'Enter your email and we will send a one-time sign-in link. It expires in 15 minutes.'}
      </p>
      {invalid && (
        <p className="font-sans text-center" style={{ marginBottom: '1rem' }}>
          That sign-in link is invalid or already used.
        </p>
      )}
      {!sent && (
        <div style={{ backgroundColor: 'var(--surface)', padding: '1.5rem', borderRadius: '0.5rem', border: '1px solid var(--border)' }}>
          <form action={requestAccountLink} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <label className="font-sans text-sm" style={{ fontWeight: 600 }}>
              Email address
              <input type="email" name="email" required autoComplete="email" placeholder="you@example.com" style={{ display: 'block', width: '100%', marginTop: '0.5rem' }} />
            </label>
            <button type="submit" className="btn btn-primary" style={{ width: '100%', padding: '0.75rem' }}>
              Email me a sign-in link
            </button>
          </form>
          <p className="font-sans text-sm text-center" style={{ marginTop: '1rem' }}>
            <Link href="/login" style={{ color: 'var(--primary)' }}>Sign in with a password</Link>
          </p>
        </div>
      )}
    </div>
  );
}
