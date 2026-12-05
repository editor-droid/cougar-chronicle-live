import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { espnWebMirror } from './constants';
import { espnJson } from './espn';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('espnJson host retry', () => {
  it('retries the same path on site.web.api.espn.com when site.api.espn.com fails', async () => {
    const site = 'https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard?groups=50&limit=400';
    const calls: Array<{ url: string; origin: string | null }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const origin = new Headers(init?.headers).get('origin');
      calls.push({ url, origin });
      if (url.startsWith('https://site.api.espn.com')) return jsonResponse({ blocked: true }, 403);
      if (url.startsWith('https://site.web.api.espn.com')) return jsonResponse({ events: ['live'] });
      return jsonResponse({}, 500);
    }) as typeof fetch;

    const ctx = { stale: false };
    const body = await espnJson(site, ctx, { store: false });
    assert.deepEqual(body, { events: ['live'] });
    assert.equal(ctx.stale, false);
    assert.deepEqual(calls.map((call) => call.url), [site, espnWebMirror(site)]);
    assert.deepEqual(calls.map((call) => call.origin), ['https://www.espn.com', 'https://www.espn.com']);
  });

  it('retries after a network failure, then serves the last good body once both hosts fail', async () => {
    const site = 'https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams/252/schedule?case=last-good';
    let fail = false;
    const calls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (!fail && url.startsWith('https://site.api.espn.com')) return jsonResponse({ record: '8-2' });
      if (!fail) return jsonResponse({}, 500);
      throw new Error('connect refused');
    }) as typeof fetch;

    const first = await espnJson(site, { stale: false }, { store: false });
    assert.deepEqual(first, { record: '8-2' });
    fail = true;
    const ctx = { stale: false };
    const second = await espnJson(site, ctx, { store: false });
    assert.deepEqual(second, { record: '8-2' });
    assert.equal(ctx.stale, true);
    assert.deepEqual(calls, [site, site, espnWebMirror(site)]);
  });

  it('does not mirror other ESPN hosts', async () => {
    const core = 'https://sports.core.api.espn.com/v2/sports/football/leagues/college-football/seasons/2026/teams/252/events?page=1';
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      return jsonResponse({}, 403);
    }) as typeof fetch;

    await assert.rejects(
      () => espnJson(core, { stale: false }, { store: false }),
      /ESPN fetch failed \(ESPN 403\)/,
    );
    assert.equal(calls, 1);
    assert.equal(espnWebMirror(core), null);
  });
});
