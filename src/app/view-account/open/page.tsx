import type { Metadata } from 'next';
import Link from 'next/link';
import prisma from '@/lib/prisma';
import {
  emailHashMatches,
  emailTokenSecret,
  verifyEmailToken,
} from '@/lib/email-tokens';
import { hashLoginToken, loginLinkIsOpen } from '@/lib/login-link';
import { openAccountLink } from '../actions';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Continue to your account',
  robots: { index: false, follow: false },
};

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] || '';
  return value || '';
}

export default async function OpenAccountLinkPage(props: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const token = first((await props.searchParams).token);
  const secret = emailTokenSecret();
  const verified = secret ? verifyEmailToken(token, secret, 'login') : null;
  let ready = false;
  if (verified?.ok) {
    const row = await prisma.loginLink.findUnique({ where: { tokenHash: hashLoginToken(token) } });
    ready = Boolean(row && loginLinkIsOpen(row, Date.now()) && emailHashMatches(row.email, verified.emailHash));
    if (ready && verified.subscriberId) {
      const subscriber = await prisma.subscriber.findUnique({
        where: { id: verified.subscriberId },
        select: { tokenVersion: true, email: true },
      });
      ready = Boolean(
        subscriber &&
          subscriber.tokenVersion === verified.tokenVersion &&
          emailHashMatches(subscriber.email, verified.emailHash),
      );
    }
  }

  return (
    <div className="container animate-fade-in" style={{ maxWidth: '440px', marginTop: '2rem', marginBottom: '6rem', textAlign: 'center' }}>
      <h1 className="font-serif" style={{ fontSize: '2rem', marginBottom: '0.75rem' }}>Continue</h1>
      {ready ? (
        <>
          <p className="font-sans text-muted" style={{ marginBottom: '1.5rem' }}>
            This link signs you in once. It is not used until you continue.
          </p>
          <form action={openAccountLink}>
            <input type="hidden" name="token" value={token} />
            <button type="submit" className="btn btn-primary" style={{ padding: '0.75rem 1.5rem' }}>
              Continue
            </button>
          </form>
        </>
      ) : (
        <>
          <p className="font-sans text-muted" style={{ marginBottom: '1.5rem' }}>
            That sign-in link is invalid or already used.
          </p>
          <Link href="/view-account" className="btn btn-primary">
            Email me a new link
          </Link>
        </>
      )}
    </div>
  );
}
