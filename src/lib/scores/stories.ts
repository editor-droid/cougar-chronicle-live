import type { ByuScoresPayload, ScoreGame, SportKey, SportScores } from './types';

export type StoryRef = {
  id: string;
  title: string;
  publishedAt: string | null;
  /** Editor-selected ESPN event. When set, it wins over title and date matching. */
  espnEventId?: string | null;
};

export function chosenEventId(story: { espnEventId?: string | null }): string | null {
  const id = story.espnEventId?.trim();
  return id ? id : null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Same window game pages already use when a story has a publish date. */
export const STORY_WINDOW_DAYS = 16;
const SPORT_KEYS = ['football', 'mens-basketball', 'womens-basketball', 'womens-soccer'] as const;
const REJECT_NEXT = new Set(['state', 'st', 'st.', 'tech', 'valley', 'a&m']);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** True when the title names this opponent and not a longer school (Utah State, Utah Tech). */
export function mentionsOpponent(title: string, opponent: string): boolean {
  const name = opponent.trim();
  if (name.length < 3) return false;
  const match = new RegExp(`\\b${escapeRegExp(name)}\\b`, 'i').exec(title);
  if (!match) return false;
  const after = title.slice(match.index + match[0].length).trim();
  const next = after.split(/\s+/)[0]?.replace(/[^a-z.&]/gi, '').toLowerCase() ?? '';
  if (next && REJECT_NEXT.has(next)) return false;
  return true;
}

export function titleMentionsSport(title: string, sport: SportKey): boolean {
  const hay = title.toLowerCase();
  // Holy War is the BYU–Utah football rivalry. Those headlines rarely say "football".
  if (sport === 'football') return hay.includes('football') || hay.includes('holy war');
  if (sport === 'womens-soccer') return hay.includes('soccer');
  if (sport === 'mens-basketball') return /men['’]?s basketball|mens basketball|men['’]?s hoops/.test(hay);
  return /women['’]?s basketball|womens basketball|women['’]?s hoops/.test(hay);
}

/** Substrings that mean the headline is about this sport, for the team-page query. */
export function sportTitleNeedles(sport: SportKey): string[] {
  if (sport === 'football') return ['football', 'holy war'];
  if (sport === 'womens-soccer') return ['soccer'];
  if (sport === 'mens-basketball') {
    return ["men's basketball", 'men’s basketball', 'mens basketball', "men's hoops", 'men’s hoops', 'mens hoops'];
  }
  return ["women's basketball", 'women’s basketball', 'womens basketball', "women's hoops", 'women’s hoops', 'womens hoops'];
}

export type SportFitGame = { id?: string; opponent: string; start: string };

function publishedMs(publishedAt: string | null | undefined): number | null {
  if (!publishedAt) return null;
  const ms = Date.parse(publishedAt);
  return Number.isFinite(ms) ? ms : null;
}

function withinStoryWindow(published: number, game: SportFitGame): boolean {
  const start = Date.parse(game.start);
  if (!Number.isFinite(start)) return false;
  return Math.abs(published - start) / DAY_MS <= STORY_WINDOW_DAYS;
}

/**
 * Team-page "Latest stories".
 * A sport word is enough. An opponent name is enough only inside the same
 * 16-day window game pages already use, so a football recap that names Utah
 * or Kansas does not stay on every sport that plays those schools later.
 * An editor-selected event id for this sport still counts. One for another
 * sport does not.
 */
export function storyFitsSport(
  story: Pick<StoryRef, 'title'> & Partial<Pick<StoryRef, 'publishedAt' | 'espnEventId'>>,
  sport: SportKey,
  games: readonly SportFitGame[],
  otherGames: readonly SportFitGame[] = [],
): boolean {
  const chosen = chosenEventId(story);
  if (chosen) {
    if (games.some((game) => game.id === chosen)) return true;
    if (otherGames.some((game) => game.id === chosen)) return false;
  }

  const own = titleMentionsSport(story.title, sport);
  const namesOther = SPORT_KEYS.some((key) => key !== sport && titleMentionsSport(story.title, key));
  if (namesOther && !own) return false;
  if (own) return true;

  const published = publishedMs(story.publishedAt);
  if (published == null) return false;
  return games.some(
    (game) => mentionsOpponent(story.title, game.opponent) && withinStoryWindow(published, game),
  );
}

function daysApart(story: StoryRef, game: ScoreGame): number | null {
  if (!story.publishedAt) return null;
  const published = Date.parse(story.publishedAt);
  const start = Date.parse(game.start);
  if (!Number.isFinite(published) || !Number.isFinite(start)) return null;
  return Math.abs(published - start) / DAY_MS;
}

/** Editor selection wins. Otherwise the opponent must be in the title, within 16 days when dated. */
export function storyMatchesGame(story: StoryRef, game: ScoreGame): boolean {
  const chosen = chosenEventId(story);
  if (chosen) return chosen === game.id;
  if (!mentionsOpponent(story.title, game.opponent)) return false;
  const days = daysApart(story, game);
  return days == null || days <= STORY_WINDOW_DAYS;
}

export function storiesForGame<T extends StoryRef>(game: ScoreGame, stories: T[]): T[] {
  return stories
    .filter((story) => storyMatchesGame(story, game))
    .sort((a, b) => {
      const aDays = daysApart(a, game) ?? 99;
      const bDays = daysApart(b, game) ?? 99;
      return aDays - bDays;
    })
    .slice(0, 4);
}

export type ListedGame = { sport: SportKey; game: ScoreGame };

export function listGames(payload: ByuScoresPayload): ListedGame[] {
  const blocks: Array<SportScores | null> = [
    payload.football,
    payload.basketball,
    payload.womensBasketball,
    payload.soccer,
  ];
  const games: ListedGame[] = [];
  for (const block of blocks) {
    if (!block) continue;
    for (const game of block.games ?? []) games.push({ sport: block.key, game });
  }
  return games;
}

/**
 * Editor-selected event id wins, including when the title names a different opponent.
 * Automatic matching runs only when the editor left the game unset.
 */
export function findGameForStory(story: StoryRef, games: ListedGame[]): ListedGame | null {
  const chosen = chosenEventId(story);
  if (chosen) return games.find((item) => item.game.id === chosen) ?? null;
  const hits = games.filter((item) => storyMatchesGame(story, item.game));
  if (hits.length === 0) return null;
  const sportHits = hits.filter((item) => titleMentionsSport(story.title, item.sport));
  const pool = sportHits.length > 0 ? sportHits : hits;
  return pool.slice().sort((a, b) => {
    const aDays = daysApart(story, a.game) ?? 99;
    const bDays = daysApart(story, b.game) ?? 99;
    if (aDays !== bDays) return aDays - bDays;
    return Date.parse(b.game.start) - Date.parse(a.game.start);
  })[0] ?? null;
}
