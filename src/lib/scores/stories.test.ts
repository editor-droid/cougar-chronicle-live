import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findGameForStory, mentionsOpponent, storiesForGame, storyFitsSport, type StoryRef } from './stories';
import type { ScoreGame, SportKey } from './types';

function game(partial: Partial<ScoreGame> & Pick<ScoreGame, 'id' | 'opponent' | 'start'>): ScoreGame {
  return {
    state: 'post',
    statusText: 'Final',
    clock: null,
    period: null,
    homeAway: 'away',
    neutral: false,
    opponentAbbrev: 'OPP',
    opponentRank: null,
    byuScore: '20',
    opponentScore: '28',
    byuWinner: false,
    byuRank: null,
    tv: null,
    venue: null,
    statBroadcastUrl: null,
    ...partial,
  };
}

const utahFootball = game({ id: 'fb', opponent: 'Utah', start: '2026-11-07T17:00:00Z' });
const utahHoops = game({
  id: 'mbb',
  opponent: 'Utah',
  start: '2026-12-12T20:00:00Z',
  state: 'pre',
  byuScore: null,
  opponentScore: null,
  byuWinner: null,
});

function listed(sport: SportKey, item: ScoreGame) {
  return { sport, game: item };
}

describe('story matching', () => {
  it('does not treat Utah State or Utah Tech as Utah', () => {
    assert.equal(mentionsOpponent('BYU football notes on Utah State', 'Utah'), false);
    assert.equal(mentionsOpponent('Preview: Utah Tech at BYU', 'Utah'), false);
    assert.equal(mentionsOpponent("Cougars fall to Utah in Salt Lake", 'Utah'), true);
  });

  it('links a story to the opponent game closest to its publish date', () => {
    const story: StoryRef = {
      id: 'a',
      title: 'Cougars fall to Utah in Salt Lake',
      publishedAt: '2026-11-08T05:00:00Z',
    };
    const match = findGameForStory(story, [
      listed('football', utahFootball),
      listed('mens-basketball', utahHoops),
    ]);
    assert.equal(match?.game.id, 'fb');
    assert.deepEqual(storiesForGame(utahFootball, [story]).map((item) => item.id), ['a']);
    assert.deepEqual(storiesForGame(utahHoops, [story]), []);
  });

  it('lets a sport word break a tie between two games on the same weekend', () => {
    const story: StoryRef = {
      id: 'b',
      title: "Men's basketball: BYU handles Utah",
      publishedAt: '2026-11-08T05:00:00Z',
    };
    const sameWeekend = game({ id: 'mbb-near', opponent: 'Utah', start: '2026-11-07T20:00:00Z' });
    const match = findGameForStory(story, [
      listed('football', utahFootball),
      listed('mens-basketball', sameWeekend),
    ]);
    assert.equal(match?.sport, 'mens-basketball');
    assert.equal(match?.game.id, 'mbb-near');
  });

  it('keeps a football story off the basketball story list', () => {
    const footballKansas = { id: 'fb-ku', opponent: 'Kansas', start: '2026-11-07T17:00:00Z' };
    const hoopsKansas = { id: 'mbb-ku', opponent: 'Kansas', start: '2027-01-20T02:00:00Z' };
    const kansasStory = {
      title: 'Kansas leaves Provo with a win',
      publishedAt: '2026-11-08T05:00:00Z',
    };
    assert.equal(
      storyFitsSport(
        { title: 'BYU football recap at Utah', publishedAt: '2026-11-08T05:00:00Z' },
        'football',
        [{ opponent: 'Utah', start: '2026-11-07T17:00:00Z' }],
      ),
      true,
    );
    assert.equal(
      storyFitsSport(
        { title: 'BYU football recap at Utah', publishedAt: '2026-11-08T05:00:00Z' },
        'mens-basketball',
        [{ opponent: 'Utah', start: '2026-11-08T20:00:00Z' }],
      ),
      false,
    );
    assert.equal(storyFitsSport(kansasStory, 'football', [footballKansas], [hoopsKansas]), true);
    assert.equal(storyFitsSport(kansasStory, 'mens-basketball', [hoopsKansas], [footballKansas]), false);
    assert.equal(
      storyFitsSport(
        { title: 'Campus notes from the library', publishedAt: '2026-11-08T05:00:00Z' },
        'football',
        [{ opponent: 'Utah', start: '2026-11-07T17:00:00Z' }],
      ),
      false,
    );
  });

  it('does not list football recaps on other sports just because the opponent is shared', () => {
    const leaks = [
      { title: "Takeaways From BYU's Win Over Cincinnati", publishedAt: '2026-11-15T15:00:00Z', opponent: 'Cincinnati', start: '2026-11-14T20:00:00Z' },
      { title: 'Kansas', publishedAt: '2026-11-16T15:00:00Z', opponent: 'Kansas', start: '2026-11-15T20:00:00Z' },
      { title: 'Monday Morning Wrap-Up: BYU Defeats Baylor 28-7', publishedAt: '2026-11-17T15:00:00Z', opponent: 'Baylor', start: '2026-11-16T20:00:00Z' },
      { title: "Takeaways from BYU's Loss at Utah", publishedAt: '2026-11-08T15:00:00Z', opponent: 'Utah', start: '2026-11-07T20:00:00Z' },
      { title: 'Holy War Survey Reveals Religious Divide, Polarized Division in Utah', publishedAt: '2026-11-09T15:00:00Z', opponent: 'Utah', start: '2026-11-07T20:00:00Z' },
    ];
    const otherSports = ['mens-basketball', 'womens-basketball', 'womens-soccer'] as const;
    for (const leak of leaks) {
      const footballGame = { id: `fb-${leak.opponent}`, opponent: leak.opponent, start: leak.start };
      const laterGame = { id: `other-${leak.opponent}`, opponent: leak.opponent, start: '2027-02-01T20:00:00Z' };
      const story = { title: leak.title, publishedAt: leak.publishedAt };
      assert.equal(storyFitsSport(story, 'football', [footballGame], [laterGame]), true, leak.title);
      for (const sport of otherSports) {
        assert.equal(storyFitsSport(story, sport, [laterGame], [footballGame]), false, `${sport} ${leak.title}`);
      }
    }
  });

  it('still lists a same-sport story that names the opponent and not the sport', () => {
    const story = {
      title: "Takeaways from BYU's win over Kansas",
      publishedAt: '2027-01-21T05:00:00Z',
    };
    const hoops = { id: 'mbb-ku', opponent: 'Kansas', start: '2027-01-20T02:00:00Z' };
    const football = { id: 'fb-ku', opponent: 'Kansas', start: '2026-11-07T17:00:00Z' };
    assert.equal(storyFitsSport(story, 'mens-basketball', [hoops], [football]), true);
    assert.equal(storyFitsSport(story, 'football', [football], [hoops]), false);
    assert.equal(
      storyFitsSport(
        { title: "Men's basketball: BYU handles Utah", publishedAt: '2026-11-08T05:00:00Z' },
        'mens-basketball',
        [{ id: 'mbb', opponent: 'Utah', start: '2027-02-01T20:00:00Z' }],
        [{ id: 'fb', opponent: 'Utah', start: '2026-11-07T17:00:00Z' }],
      ),
      true,
    );
  });

  it('keeps an editor-selected game on that sport only', () => {
    const story = {
      title: 'Kansas',
      publishedAt: '2026-11-08T05:00:00Z',
      espnEventId: 'fb-ku',
    };
    const football = { id: 'fb-ku', opponent: 'Kansas', start: '2026-11-07T17:00:00Z' };
    const hoops = { id: 'mbb-ku', opponent: 'Kansas', start: '2026-11-08T02:00:00Z' };
    assert.equal(storyFitsSport(story, 'football', [football], [hoops]), true);
    assert.equal(storyFitsSport(story, 'mens-basketball', [hoops], [football]), false);
  });
});
