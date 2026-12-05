import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSport } from './assemble';
import { completeScores, pollDelayMs, sportsForBrowser, type ShownScores } from './browser-scores';
import { COLD_REVALIDATE_SECONDS, espnWebMirror, HOT_REVALIDATE_SECONDS, SCHEDULE_URL } from './constants';
import { SPORT_SPECS } from './paths';
import { scoreboardUrls, teamScheduleUrl } from './site-board';
import type { ScoreGame, SportKey, SportScores } from './types';

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
const basketballSchedule = JSON.parse(readFileSync(join(fixtureDir, 'basketball-schedule.json'), 'utf8'));
const footballSchedule = JSON.parse(readFileSync(join(fixtureDir, 'football-schedule.json'), 'utf8'));

const NOW = Date.parse('2026-11-19T02:30:00Z');
const HOOPS = SPORT_SPECS['mens-basketball'];
const HOOPS_SCHEDULE = teamScheduleUrl(HOOPS.path, HOOPS.teamId);
const HOOPS_BOARD = scoreboardUrls(HOOPS.path, [])[0];

const liveBoard = {
  events: [{
    id: '401921742',
    date: '2026-11-19T02:00Z',
    competitions: [{
      date: '2026-11-19T02:00Z',
      neutralSite: false,
      competitors: [
        {
          id: '252',
          homeAway: 'home',
          score: '40',
          team: { id: '252', abbreviation: 'BYU', shortDisplayName: 'BYU' },
        },
        {
          id: '2458',
          homeAway: 'away',
          score: '38',
          team: { id: '2458', abbreviation: 'UNCO', shortDisplayName: 'N Colorado' },
        },
      ],
      status: {
        displayClock: '12:01',
        period: 1,
        type: { state: 'in', shortDetail: '12:01 - 1st' },
      },
    }],
  }],
};

function scheduled(id: string): ScoreGame {
  return {
    id,
    start: '2026-12-20T20:00:00Z',
    state: 'pre',
    statusText: 'Sat',
    clock: null,
    period: null,
    homeAway: 'home',
    neutral: false,
    opponent: 'Kansas',
    opponentAbbrev: 'KU',
    opponentRank: null,
    byuScore: null,
    opponentScore: null,
    byuWinner: null,
    byuRank: null,
    tv: null,
    venue: null,
    statBroadcastUrl: null,
  };
}

function block(key: SportKey): SportScores {
  const sport = buildSport({
    key,
    label: SPORT_SPECS[key].label,
    games: [scheduled(key)],
    record: '1-0',
    standing: null,
    scheduleUrl: SCHEDULE_URL[key],
  });
  assert.ok(sport);
  return sport;
}

function shown(overrides: Partial<ShownScores> = {}): ShownScores {
  return {
    show: true,
    updatedAt: '2026-12-05T20:00:00.000Z',
    stale: false,
    revalidateSeconds: COLD_REVALIDATE_SECONDS,
    football: block('football'),
    basketball: block('mens-basketball'),
    womensBasketball: block('womens-basketball'),
    soccer: block('womens-soccer'),
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function espnFetch(routes: (url: string) => unknown): { fetch: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    const body = routes(url);
    if (body instanceof Response) return body;
    return jsonResponse(body);
  }) as typeof fetch;
  return { fetch: fetchImpl, calls };
}

describe('browser score fallback', () => {
  it('does not call ESPN when the server payload is complete and fresh', async () => {
    const server = shown();
    const { fetch: fetchImpl, calls } = espnFetch(() => {
      throw new Error('ESPN should not be called');
    });
    const result = await completeScores(server, { fetch: fetchImpl, now: NOW });
    assert.equal(result, server);
    assert.deepEqual(calls, []);
    assert.deepEqual(sportsForBrowser(server), []);
  });

  it('fetches only the sports the server left empty', async () => {
    const server = shown({ basketball: null });
    const { fetch: fetchImpl, calls } = espnFetch((url) => {
      if (url === HOOPS_SCHEDULE) return basketballSchedule;
      if (url === HOOPS_BOARD) return liveBoard;
      throw new Error(`unexpected ${url}`);
    });
    const result = await completeScores(server, { fetch: fetchImpl, now: NOW });
    assert.ok(result);
    assert.equal(result.football, server.football);
    assert.equal(result.womensBasketball, server.womensBasketball);
    assert.equal(result.soccer, server.soccer);
    assert.equal(result.stale, false);
    assert.equal(result.basketball?.live?.opponent, 'N Colorado');
    assert.equal(result.basketball?.live?.byuScore, '40');
    assert.equal(result.basketball?.live?.opponentScore, '38');
    assert.equal(result.basketball?.live?.clock, '12:01');
    assert.equal(result.basketball?.live?.period, 1);
    assert.equal(result.basketball?.last?.opponent, 'Montana St');
    assert.equal(result.basketball?.record, '4-0');
    assert.ok(calls.every((url) => url.includes('/basketball/mens-college-basketball/')));
    assert.ok(calls.includes(HOOPS_SCHEDULE));
    assert.ok(calls.includes(HOOPS_BOARD));
    assert.equal(pollDelayMs(result), 30_000);
  });

  it('builds live scores from the browser when the server shows nothing, retrying site.web.api once', async () => {
    const mirrorSchedule = espnWebMirror(HOOPS_SCHEDULE);
    const mirrorBoard = espnWebMirror(HOOPS_BOARD);
    assert.equal(mirrorSchedule, HOOPS_SCHEDULE.replace('https://site.api.espn.com', 'https://site.web.api.espn.com'));
    assert.equal(mirrorBoard, HOOPS_BOARD.replace('https://site.api.espn.com', 'https://site.web.api.espn.com'));
    const { fetch: fetchImpl, calls } = espnFetch((url) => {
      if (url.startsWith('https://site.api.espn.com')) return jsonResponse({ blocked: true }, 403);
      if (url === mirrorSchedule) return basketballSchedule;
      if (url === mirrorBoard) return liveBoard;
      if (url.includes('/schedule') || url.includes('/scoreboard')) return { events: [] };
      throw new Error(`unexpected ${url}`);
    });
    const result = await completeScores({ show: false }, { fetch: fetchImpl, now: NOW });
    assert.ok(result);
    assert.equal(result.show, true);
    assert.equal(result.stale, false);
    assert.equal(result.football, null);
    assert.equal(result.basketball?.live?.state, 'in');
    assert.equal(result.basketball?.label, "Men's Basketball");
    assert.equal(result.basketball?.scheduleUrl, SCHEDULE_URL['mens-basketball']);
    assert.ok(calls.includes(HOOPS_SCHEDULE));
    assert.ok(mirrorSchedule && calls.includes(mirrorSchedule));
    assert.ok(calls.includes(HOOPS_BOARD));
    assert.ok(mirrorBoard && calls.includes(mirrorBoard));
    assert.ok(calls.some((url) => url.includes('/soccer/usa.ncaa.w.1/teams/20516/schedule')));
  });

  it('clears stale after a browser refresh and keeps the server block when that refresh fails', async () => {
    const server = shown({
      stale: true,
      basketball: null,
      womensBasketball: null,
      soccer: null,
    });
    const refreshed = espnFetch((url) => {
      if (url === teamScheduleUrl(SPORT_SPECS.football.path, SPORT_SPECS.football.teamId)) return footballSchedule;
      if (url === scoreboardUrls(SPORT_SPECS.football.path, [])[0]) return { events: [] };
      if (url === HOOPS_SCHEDULE) return basketballSchedule;
      if (url === HOOPS_BOARD) return liveBoard;
      if (url.includes('/schedule') || url.includes('/scoreboard')) return { events: [] };
      throw new Error(`unexpected ${url}`);
    });
    const fresh = await completeScores(server, { fetch: refreshed.fetch, now: NOW });
    assert.ok(fresh);
    assert.equal(fresh.stale, false);
    assert.equal(fresh.football?.record, '8-2');
    assert.equal(fresh.basketball?.live?.opponent, 'N Colorado');
    assert.equal(fresh.revalidateSeconds, HOT_REVALIDATE_SECONDS);

    const failed = espnFetch(() => {
      throw new Error('blocked');
    });
    const kept = await completeScores(server, { fetch: failed.fetch, now: NOW });
    assert.equal(kept, server);
    assert.equal(kept?.stale, true);
    assert.equal(pollDelayMs(server), COLD_REVALIDATE_SECONDS * 1000);
  });

  it('polls live games about every 30s and otherwise keeps the server cadence', () => {
    const quiet = shown();
    assert.equal(pollDelayMs(quiet), COLD_REVALIDATE_SECONDS * 1000);
    assert.equal(pollDelayMs({ ...quiet, revalidateSeconds: HOT_REVALIDATE_SECONDS }), HOT_REVALIDATE_SECONDS * 1000);
    assert.equal(pollDelayMs({ ...quiet, revalidateSeconds: 5 }), 30_000);
    const live = shown();
    assert.ok(live.basketball);
    live.basketball = { ...live.basketball, live: { ...scheduled('live'), state: 'in' } };
    assert.equal(pollDelayMs(live), 30_000);
    assert.deepEqual(sportsForBrowser({ show: false }), ['football', 'mens-basketball', 'womens-basketball', 'womens-soccer']);
    assert.deepEqual(sportsForBrowser(shown({ stale: true })), ['football', 'mens-basketball', 'womens-basketball', 'womens-soccer']);
    assert.deepEqual(sportsForBrowser(shown({ soccer: null })), ['womens-soccer']);
  });
});
