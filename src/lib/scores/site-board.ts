import { ESPN_SITE } from './constants';
import { denverYmd } from './format';
import { blankToNull, parseSiteEvent, scheduleDocumentSchema, scoreboardSchema } from './parse';
import type { ScoreGame } from './types';

/** Team schedule on the ESPN site API. */
export function teamScheduleUrl(sportPath: string, teamId: string): string {
  return `${ESPN_SITE}/${sportPath}/teams/${teamId}/schedule`;
}

/**
 * Today's scoreboard, plus any non-final game that is near now but falls on a
 * different Denver date. ESPN's default college basketball scoreboard lists
 * only featured games; groups=50 (all of Division I) includes every BYU game.
 */
export function scoreboardUrls(sportPath: string, dates: string[]): string[] {
  const all = sportPath.includes('basketball') ? 'groups=50&limit=400' : '';
  return [
    `${ESPN_SITE}/${sportPath}/scoreboard${all ? `?${all}` : ''}`,
    ...dates.map((date) => `${ESPN_SITE}/${sportPath}/scoreboard?dates=${date}${all ? `&${all}` : ''}`),
  ];
}

export function extraDates(games: ScoreGame[], now: number): string[] {
  const today = denverYmd(new Date(now).toISOString());
  const dates = new Set<string>();
  for (const game of games) {
    if (game.state === 'post') continue;
    const start = Date.parse(game.start);
    if (!Number.isFinite(start)) continue;
    if (start - now > 6 * 60 * 60 * 1000 || now - start > 3 * 60 * 60 * 1000) continue;
    const ymd = denverYmd(game.start);
    if (ymd && ymd !== today) dates.add(ymd);
  }
  return [...dates];
}

export function readTeamSchedule(json: unknown, teamId: string): {
  ok: boolean;
  events: unknown[];
  games: ScoreGame[];
  record: string | null;
  standing: string | null;
  seasonYear: number | null;
} {
  const parsed = scheduleDocumentSchema.safeParse(json);
  if (!parsed.success) {
    return { ok: false, events: [], games: [], record: null, standing: null, seasonYear: null };
  }
  const events = parsed.data.events ?? [];
  return {
    ok: true,
    events,
    games: overlaySite([], events, teamId),
    record: blankToNull(parsed.data.team?.recordSummary),
    standing: blankToNull(parsed.data.team?.standingSummary),
    seasonYear: parsed.data.season?.year ?? null,
  };
}

export function scoreboardEvents(json: unknown): unknown[] {
  const parsed = scoreboardSchema.safeParse(json);
  if (!parsed.success || !parsed.data.events) return [];
  return parsed.data.events;
}

/** Schedule events fill in opponent, rank, TV, and venue without dropping a prior game. */
export function overlaySite(games: ScoreGame[], events: unknown[], teamId: string): ScoreGame[] {
  const byId = new Map(games.map((game) => [game.id, game]));
  for (const raw of events) {
    const parsed = parseSiteEvent(raw, { teamId, source: 'event' });
    if (!parsed) continue;
    const prev = byId.get(parsed.id);
    if (!prev) {
      byId.set(parsed.id, parsed);
      continue;
    }
    byId.set(parsed.id, {
      ...prev,
      opponent: parsed.opponent || prev.opponent,
      opponentAbbrev: parsed.opponentAbbrev || prev.opponentAbbrev,
      opponentRank: parsed.opponentRank ?? prev.opponentRank,
      byuRank: parsed.byuRank ?? prev.byuRank,
      tv: parsed.tv ?? prev.tv,
      venue: parsed.venue ?? prev.venue,
      neutral: parsed.neutral || prev.neutral,
      homeAway: parsed.homeAway,
      start: prev.start || parsed.start,
      statBroadcastUrl: parsed.statBroadcastUrl ?? prev.statBroadcastUrl,
    });
  }
  return [...byId.values()];
}

/** Scoreboard wins on live state and the score. */
export function mergeScoreboardEvents(games: ScoreGame[], events: unknown[], teamId: string): ScoreGame[] {
  const byId = new Map(games.map((game) => [game.id, game]));
  for (const raw of events) {
    const parsed = parseSiteEvent(raw, { teamId, source: 'scoreboard' });
    if (!parsed) continue;
    const prev = byId.get(parsed.id);
    if (!prev) {
      byId.set(parsed.id, parsed);
      continue;
    }
    byId.set(parsed.id, {
      ...prev,
      state: parsed.state,
      statusText: parsed.statusText || prev.statusText,
      clock: parsed.clock ?? prev.clock,
      period: parsed.period ?? prev.period,
      byuScore: parsed.byuScore ?? prev.byuScore,
      opponentScore: parsed.opponentScore ?? prev.opponentScore,
      byuWinner: parsed.byuWinner ?? prev.byuWinner,
      tv: parsed.tv ?? prev.tv,
      start: prev.start || parsed.start,
      statBroadcastUrl: parsed.statBroadcastUrl ?? prev.statBroadcastUrl,
    });
  }
  return [...byId.values()];
}
