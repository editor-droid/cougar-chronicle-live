import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sessionClaimsFromUser } from './auth-policy';
import { LOGIN_LINK_TTL_MS } from './email-tokens';
import { applyLoginLinkClaim } from './login-link';
import { planMagicLinkAccount, readerCreateData } from './magic-link-account';
import { publicRegistrationRole } from './roles';

const NOW = Date.parse('2026-12-03T17:00:00.000Z');

describe('magic link accounts', () => {
  it('gives a new list-only subscriber a reader user and a session', () => {
    const plan = planMagicLinkAccount({
      claimed: true,
      subscriberActive: true,
      existingUser: null,
    });
    assert.equal(plan.action, 'create');
    assert.equal(plan.create, true);
    if (plan.action !== 'create') return;
    assert.equal(plan.role, 'USER');
    assert.equal(plan.password, null);
    assert.equal(plan.emailVerified, true);

    const row = readerCreateData('reader@example.com', 'Reader', new Date(NOW));
    assert.equal(row.role, 'USER');
    assert.equal(row.role, publicRegistrationRole());
    assert.equal(row.password, null);
    assert.equal(row.emailVerified.getTime(), NOW);
    assert.deepEqual(sessionClaimsFromUser({ role: row.role, archivedAt: null }), { role: 'USER' });
  });

  it('creates nothing when the link is replayed', () => {
    const row = { tokenHash: 'abc', consumedAt: null as number | null, expiresAt: NOW + LOGIN_LINK_TTL_MS };
    assert.equal(applyLoginLinkClaim(row, 'abc', NOW), true);
    const first = planMagicLinkAccount({
      claimed: true,
      subscriberActive: true,
      existingUser: null,
    });
    assert.equal(first.create, true);
    assert.equal(applyLoginLinkClaim(row, 'abc', NOW + 1), false);
    const replay = planMagicLinkAccount({
      claimed: false,
      subscriberActive: true,
      existingUser: null,
    });
    assert.deepEqual(replay, { action: 'none', create: false });
  });

  it('creates nothing for an unknown email', () => {
    const plan = planMagicLinkAccount({
      claimed: true,
      subscriberActive: false,
      existingUser: null,
    });
    assert.deepEqual(plan, { action: 'none', create: false });
  });

  it('never elevates the role', () => {
    assert.equal(publicRegistrationRole('WRITER'), 'USER');
    assert.equal(publicRegistrationRole('EDITOR'), 'USER');
    assert.equal(publicRegistrationRole('ADMIN'), 'USER');
    assert.equal(readerCreateData('reader@example.com', null, new Date(NOW)).role, 'USER');

    const raced = planMagicLinkAccount({
      claimed: true,
      subscriberActive: true,
      existingUser: { role: 'EDITOR', archived: false },
    });
    assert.equal(raced.action, 'sign-in');
    assert.equal(raced.create, false);
    if (raced.action === 'sign-in') assert.equal(raced.role, 'EDITOR');
  });

  it('does not create a reader for an inactive subscriber', () => {
    const plan = planMagicLinkAccount({
      claimed: true,
      subscriberActive: false,
      existingUser: null,
    });
    assert.equal(plan.create, false);
  });
});
