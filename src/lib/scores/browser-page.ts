import { browserSportBlock } from './browser-scores';
import { fetchEspnJson } from './espn-public';
import { SPORT_SPECS, leadersUrl, standingsUrl, statisticsUrl, summaryUrl } from './paths';
import {
  athleteDisplayName,
  leaderAthleteRefs,
  parseSeasonLeaders,
  parseTeamAverages,
  type SeasonLeader,
  type AverageStat,
} from './season';
import { parseConferenceStandings, type ConferenceTable } from './standings';
import { mergeScheduleGame, parseGameSummary, type GameSummary } from './summary';
import type { ScoreGame, SportKey, SportScores } from './types';

export type SeasonSnapshot = {
  averages: AverageStat[];
  leaders: SeasonLeader[];
};

export type GamePageData = {
  sport: SportScores;
  game: ScoreGame;
  summary: GameSummary | null;
};

function fetchOf(fetchFn?: typeof fetch): typeof fetch {
  return fetchFn ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
}

export async function browserStandings(
  sport: SportKey,
  fetchFn?: typeof fetch,
): Promise<ConferenceTable | null> {
  const raw = await fetchEspnJson(standingsUrl(sport), fetchOf(fetchFn));
  return parseConferenceStandings(raw, SPORT_SPECS[sport].teamId);
}

/** Statistics are on site.api. Leader names come from the core leaders document. */
export async function browserSeason(
  sport: SportKey,
  year: number,
  fetchFn?: typeof fetch,
): Promise<SeasonSnapshot> {
  const read = fetchOf(fetchFn);
  const [stats, leadersDoc] = await Promise.all([
    fetchEspnJson(statisticsUrl(sport), read).catch(() => null),
    fetchEspnJson(leadersUrl(sport, year), read).catch(() => null),
  ]);
  const names: Record<string, string> = {};
  if (leadersDoc) {
    const refs = leaderAthleteRefs(leadersDoc);
    const resolved = await Promise.all(refs.map(async (item) => {
      try {
        const body = await fetchEspnJson(item.ref, read);
        return { id: item.id, name: athleteDisplayName(body) };
      } catch {
        return { id: item.id, name: null };
      }
    }));
    for (const item of resolved) {
      if (item.name) names[item.id] = item.name;
    }
  }
  return {
    averages: stats ? parseTeamAverages(stats) : [],
    leaders: leadersDoc ? parseSeasonLeaders(leadersDoc, names) : [],
  };
}

export async function browserGameSummary(
  sport: SportKey,
  game: ScoreGame,
  fetchFn?: typeof fetch,
): Promise<GameSummary | null> {
  const raw = await fetchEspnJson(summaryUrl(sport, game.id), fetchOf(fetchFn));
  return parseGameSummary(raw, {
    teamId: SPORT_SPECS[sport].teamId,
    eventDate: game.start,
    sport,
  });
}

/**
 * Schedule plus summary for one event. Returns null when that id is not on
 * BYU's schedule. The page still renders; it does not 404.
 */
export async function browserGamePage(
  sport: SportKey,
  eventId: string,
  options?: { fetch?: typeof fetch; now?: number; sportBlock?: SportScores | null },
): Promise<GamePageData | null> {
  const block = options?.sportBlock ?? await browserSportBlock(sport, options);
  const scheduled = block?.games.find((game) => game.id === eventId) ?? null;
  if (!block || !scheduled) return null;
  let summary: GameSummary | null = null;
  try {
    summary = await browserGameSummary(sport, scheduled, options?.fetch);
  } catch {
    summary = null;
  }
  return {
    sport: block,
    game: mergeScheduleGame(scheduled, summary?.game ?? null),
    summary,
  };
}
