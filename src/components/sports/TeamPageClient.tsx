'use client';

import { useEffect, useState } from 'react';
import TeamView from '@/components/sports/TeamView';
import { browserSeason, browserStandings, type SeasonSnapshot } from '@/lib/scores/browser-page';
import { browserSportBlock } from '@/lib/scores/browser-scores';
import { SCHEDULE_URL } from '@/lib/scores/constants';
import { SPORT_SPECS } from '@/lib/scores/paths';
import type { ConferenceTable } from '@/lib/scores/standings';
import type { LinkedStory } from '@/lib/scores/story-query';
import type { SportKey, SportScores } from '@/lib/scores/types';

const EMPTY_SEASON: SeasonSnapshot = { averages: [], leaders: [] };

function shellSport(sport: SportKey): SportScores {
  return {
    key: sport,
    label: SPORT_SPECS[sport].label,
    record: null,
    standing: null,
    rank: null,
    live: null,
    last: null,
    next: null,
    upcoming: [],
    scheduleUrl: SCHEDULE_URL[sport],
    liveStatsUrl: null,
    games: [],
    seasonYear: null,
  };
}

export default function TeamPageClient({
  sportKey,
  sport,
  table,
  season,
  stories,
}: {
  sportKey: SportKey;
  sport: SportScores | null;
  table: ConferenceTable | null;
  season: SeasonSnapshot;
  stories: LinkedStory[];
}) {
  const [block, setBlock] = useState<SportScores | null>(sport);
  const [standings, setStandings] = useState<ConferenceTable | null>(table);
  const [snapshot, setSnapshot] = useState<SeasonSnapshot>(season);
  const [loading, setLoading] = useState(!sport);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      let next = sport;
      if (!next) {
        try {
          next = await browserSportBlock(sportKey);
        } catch {
          next = null;
        }
        if (cancelled) return;
        if (next) setBlock(next);
      }

      const jobs: Promise<void>[] = [];
      if (!table) {
        jobs.push(browserStandings(sportKey).then((value) => {
          if (!cancelled && value && value.rows.length > 0) setStandings(value);
        }).catch(() => undefined));
      }
      const year = next?.seasonYear ?? null;
      if (year && (season.averages.length === 0 || season.leaders.length === 0)) {
        jobs.push(browserSeason(sportKey, year).then((value) => {
          if (cancelled) return;
          setSnapshot((current) => ({
            averages: current.averages.length > 0 ? current.averages : value.averages,
            leaders: current.leaders.length > 0 ? current.leaders : value.leaders,
          }));
        }).catch(() => undefined));
      }
      await Promise.all(jobs);
      if (!cancelled) setLoading(false);
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [sportKey, sport, table, season]);

  return (
    <TeamView
      sport={block ?? shellSport(sportKey)}
      table={standings}
      season={snapshot.averages.length > 0 || snapshot.leaders.length > 0 ? snapshot : EMPTY_SEASON}
      stories={stories}
      loading={loading && !block}
    />
  );
}
