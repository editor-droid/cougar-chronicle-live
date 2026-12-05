import { buildSport, chooseRevalidateSeconds } from './assemble';
import { COLD_REVALIDATE_SECONDS, espnWebMirror, SCHEDULE_URL } from './constants';
import { SPORT_SPECS } from './paths';
import {
  extraDates,
  mergeScoreboardEvents,
  readTeamSchedule,
  scoreboardEvents,
  scoreboardUrls,
  teamScheduleUrl,
} from './site-board';
import type { ByuScoresPayload, SportKey, SportScores } from './types';

export type ShownScores = { show: true } & ByuScoresPayload;

const SPORT_KEYS = Object.keys(SPORT_SPECS) as SportKey[];

const FIELD: Record<SportKey, 'football' | 'basketball' | 'womensBasketball' | 'soccer'> = {
  football: 'football',
  'mens-basketball': 'basketball',
  'womens-basketball': 'womensBasketball',
  'womens-soccer': 'soccer',
};

const LIVE_POLL_MS = 30_000;

export function isShownPayload(value: unknown): value is ShownScores {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<ShownScores>;
  return record.show === true && SPORT_KEYS.some((key) => record[FIELD[key]] != null);
}

/** Sports the browser should load. Empty when the server payload is complete and fresh. */
export function sportsForBrowser(value: unknown): SportKey[] {
  if (!isShownPayload(value) || value.stale) return [...SPORT_KEYS];
  return SPORT_KEYS.filter((key) => value[FIELD[key]] == null);
}

export function pollDelayMs(data: Pick<ByuScoresPayload, 'revalidateSeconds' | 'football' | 'basketball' | 'womensBasketball' | 'soccer'>): number {
  const live = SPORT_KEYS.some((key) => data[FIELD[key]]?.live);
  if (live) return LIVE_POLL_MS;
  const seconds = Number.isFinite(data.revalidateSeconds) ? data.revalidateSeconds : 30;
  return Math.min(Math.max(seconds, 30), 20 * 60) * 1000;
}

async function readJson(url: string, fetchFn: typeof fetch): Promise<unknown> {
  const response = await fetchFn(url, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`ESPN ${response.status}`);
  return response.json();
}

async function fetchEspn(url: string, fetchFn: typeof fetch): Promise<unknown> {
  try {
    return await readJson(url, fetchFn);
  } catch (error) {
    const mirror = espnWebMirror(url);
    if (!mirror) throw error;
    return readJson(mirror, fetchFn);
  }
}

async function fetchSportBlock(key: SportKey, fetchFn: typeof fetch, now: number): Promise<SportScores | null> {
  const spec = SPORT_SPECS[key];
  const schedule = await fetchEspn(teamScheduleUrl(spec.path, spec.teamId), fetchFn);
  const read = readTeamSchedule(schedule, spec.teamId);
  const boards = await Promise.all(scoreboardUrls(spec.path, extraDates(read.games, now)).map(async (url) => {
    try {
      return await fetchEspn(url, fetchFn);
    } catch {
      return null;
    }
  }));
  const events = boards.flatMap((board) => (board ? scoreboardEvents(board) : []));
  return buildSport({
    key: spec.key,
    label: spec.label,
    games: mergeScoreboardEvents(read.games, events, spec.teamId),
    record: read.record,
    standing: read.standing,
    scheduleUrl: SCHEDULE_URL[key],
    seasonYear: read.seasonYear,
  });
}

/**
 * Fill sports the server could not load. A thrown ESPN fetch keeps the server
 * block; a parsed block replaces it. `stale` stays set only when a stale
 * server block could not be refreshed.
 */
export async function completeScores(
  serverJson: unknown,
  options?: { fetch?: typeof fetch; now?: number },
): Promise<ShownScores | null> {
  const needed = sportsForBrowser(serverJson);
  const server = isShownPayload(serverJson) ? serverJson : null;
  if (needed.length === 0) return server;

  const now = options?.now ?? Date.now();
  const fetchFn = options?.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const results = await Promise.all(needed.map(async (key) => {
    try {
      return { key, ok: true as const, block: await fetchSportBlock(key, fetchFn, now) };
    } catch {
      return { key, ok: false as const, block: null };
    }
  }));

  if (server && results.every((result) => !result.ok)) return server;

  const next: ByuScoresPayload = {
    updatedAt: server?.updatedAt ?? new Date(now).toISOString(),
    stale: false,
    revalidateSeconds: server?.revalidateSeconds ?? COLD_REVALIDATE_SECONDS,
    football: server?.football ?? null,
    basketball: server?.basketball ?? null,
    womensBasketball: server?.womensBasketball ?? null,
    soccer: server?.soccer ?? null,
  };

  let keptStale = false;
  let refreshed = false;
  for (const result of results) {
    const field = FIELD[result.key];
    if (result.ok && result.block) {
      next[field] = result.block;
      refreshed = true;
      continue;
    }
    if (server?.stale && server[field]) keptStale = true;
  }

  if (!SPORT_KEYS.some((key) => next[FIELD[key]])) return null;
  if (refreshed) next.updatedAt = new Date(now).toISOString();
  next.stale = Boolean(server?.stale && keptStale);
  next.revalidateSeconds = chooseRevalidateSeconds(
    [next.football, next.basketball, next.womensBasketball, next.soccer],
    now,
  );
  return { show: true, ...next };
}
