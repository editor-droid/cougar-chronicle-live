import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { browserGamePage, browserSeason, browserStandings } from './browser-page';
import { espnWebMirror } from './constants';
import { leadersUrl, SPORT_SPECS, standingsUrl, statisticsUrl, summaryUrl } from './paths';
import { teamScheduleUrl } from './site-board';

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
const basketballSchedule = JSON.parse(readFileSync(join(fixtureDir, 'basketball-schedule.json'), 'utf8'));

const NOW = Date.parse('2026-12-05T22:00:00Z');
const HOOPS = SPORT_SPECS['mens-basketball'];
const SCHEDULE = teamScheduleUrl(HOOPS.path, HOOPS.teamId);
const EVENT = '401921742';

const summaryDoc = {
  header: {
    id: EVENT,
    competitions: [{
      competitors: [
        {
          id: '252',
          homeAway: 'home',
          score: '80',
          winner: true,
          team: { id: '252', abbreviation: 'BYU', shortDisplayName: 'BYU' },
          linescores: [{ displayValue: '40' }, { displayValue: '40' }],
          record: [{ type: 'total', summary: '5-0' }],
        },
        {
          id: '2458',
          homeAway: 'away',
          score: '70',
          winner: false,
          team: { id: '2458', abbreviation: 'UNCO', shortDisplayName: 'N Colorado' },
          linescores: [{ displayValue: '30' }, { displayValue: '40' }],
        },
      ],
      status: { type: { state: 'post', completed: true, shortDetail: 'Final' } },
    }],
  },
  boxscore: {
    players: [{
      team: { id: '252', shortDisplayName: 'BYU' },
      statistics: [{
        name: 'scoring',
        labels: ['PTS'],
        athletes: [{ athlete: { displayName: 'AJ Dybantsa' }, stats: ['28'] }],
        totals: ['80'],
      }],
    }],
  },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('sport and game page fallback', () => {
  it('mirrors site.api page URLs and leaves the core leaders host alone', () => {
    for (const url of [
      summaryUrl('mens-basketball', EVENT),
      standingsUrl('mens-basketball'),
      statisticsUrl('mens-basketball'),
      SCHEDULE,
    ]) {
      assert.equal(espnWebMirror(url), url.replace('https://site.api.espn.com', 'https://site.web.api.espn.com'));
    }
    assert.equal(espnWebMirror(leadersUrl('mens-basketball', 2026)), null);
  });

  it('builds standings, averages, and leader names in the browser', async () => {
    const athlete = 'https://sports.core.api.espn.com/v2/sports/basketball/leagues/mens-college-basketball/seasons/2026/athletes/5142718';
    const calls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url === statisticsUrl('mens-basketball')) {
        return jsonResponse({
          results: { stats: { categories: [{ stats: [{ name: 'avgPoints', displayValue: '84.5' }] }] } },
        });
      }
      if (url === leadersUrl('mens-basketball', 2026)) {
        return jsonResponse({
          categories: [{
            name: 'pointsPerGame',
            displayName: 'Points Per Game',
            leaders: [{ displayValue: '25.3', athlete: { $ref: athlete } }],
          }],
        });
      }
      if (url === athlete) return jsonResponse({ displayName: 'AJ Dybantsa' });
      if (url === standingsUrl('mens-basketball')) {
        return jsonResponse({
          children: [{
            name: 'Big 12 Conference',
            standings: {
              entries: [{
                team: { id: '252', shortDisplayName: 'BYU' },
                stats: [
                  { abbreviation: 'overall', displayValue: '9-2' },
                  { abbreviation: 'CONF', displayValue: '6-2' },
                ],
              }],
            },
          }],
        });
      }
      return jsonResponse({}, 404);
    }) as typeof fetch;

    const season = await browserSeason('mens-basketball', 2026, fetchImpl);
    assert.deepEqual(season.averages, [{ label: 'Points per game', value: '84.5' }]);
    assert.deepEqual(season.leaders, [{ category: 'Points Per Game', name: 'AJ Dybantsa', line: '25.3' }]);
    assert.ok(calls.includes(athlete));
    assert.equal(calls.filter((url) => url.includes('site.web.api.espn.com')).length, 0);

    const table = await browserStandings('mens-basketball', fetchImpl);
    assert.equal(table?.name, 'Big 12 Conference');
    assert.equal(table?.rows[0]?.byu, true);
    assert.equal(table?.rows[0]?.overall, '9-2');
  });

  it('loads a game page box score from the browser when the server schedule is missing', async () => {
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('https://site.api.espn.com') && url.includes('/schedule')) return jsonResponse({}, 403);
      if (url === espnWebMirror(SCHEDULE)) return jsonResponse(basketballSchedule);
      if (url.includes('/scoreboard')) return jsonResponse({ events: [] });
      if (url === summaryUrl('mens-basketball', EVENT) || url === espnWebMirror(summaryUrl('mens-basketball', EVENT))) {
        return jsonResponse(summaryDoc);
      }
      return jsonResponse({}, 404);
    }) as typeof fetch;

    const page = await browserGamePage('mens-basketball', EVENT, { fetch: fetchImpl, now: NOW });
    assert.ok(page);
    assert.equal(page.game.opponent, 'N Colorado');
    assert.equal(page.game.byuScore, '80');
    assert.equal(page.game.state, 'post');
    assert.equal(page.summary?.box[0]?.groups[0]?.rows[0]?.name, 'AJ Dybantsa');
    assert.equal(page.sport.key, 'mens-basketball');

    const missing = await browserGamePage('mens-basketball', '999999', { fetch: fetchImpl, now: NOW });
    assert.equal(missing, null);
  });
});
