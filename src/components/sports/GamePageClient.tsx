'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import GameView from '@/components/sports/GameView';
import { browserGamePage, browserGameSummary, type GamePageData } from '@/lib/scores/browser-page';
import { SPORT_SPECS, teamHref } from '@/lib/scores/paths';
import { mergeScheduleGame } from '@/lib/scores/summary';
import type { LinkedStory } from '@/lib/scores/story-query';
import type { SportKey } from '@/lib/scores/types';

const LIVE_POLL_MS = 30_000;

export default function GamePageClient({
  sport,
  eventId,
  page,
  stories,
}: {
  sport: SportKey;
  eventId: string;
  page: GamePageData | null;
  stories: LinkedStory[];
}) {
  const [data, setData] = useState<GamePageData | null>(page);
  const [loading, setLoading] = useState(!page);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function load(current: GamePageData | null) {
      try {
        let next = current;
        if (!next) {
          next = await browserGamePage(sport, eventId);
        } else if (!next.summary || next.game.state === 'in') {
          const summary = await browserGameSummary(sport, next.game).catch(() => null);
          next = summary
            ? { ...next, summary, game: mergeScheduleGame(next.game, summary.game) }
            : next;
        }
        if (cancelled) return;
        if (next) setData(next);
        setLoading(false);
        if (next?.game.state === 'in') timer = setTimeout(() => load(next), LIVE_POLL_MS);
      } catch {
        if (!cancelled) setLoading(false);
      }
    }

    const serverDone = page?.summary && page.game.state !== 'in';
    if (!serverDone) load(page);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [sport, eventId, page]);

  if (data) return <GameView page={data} stories={stories} />;

  const label = SPORT_SPECS[sport].label;
  return (
    <article className="game-page" aria-busy={loading}>
      <nav aria-label="Breadcrumb" className="sports-crumb">
        <Link href="/sports">Sports</Link>
        <span aria-hidden="true">/</span>
        <Link href={teamHref(sport)}>{label}</Link>
      </nav>
      <header className="game-page__head">
        <p className="sports-kicker">{label}</p>
        <h1 className="font-serif">{loading ? label : 'Score unavailable'}</h1>
      </header>
      {loading ? null : (
        <p className="sports-note">This game isn&apos;t on the BYU schedule.</p>
      )}
    </article>
  );
}
