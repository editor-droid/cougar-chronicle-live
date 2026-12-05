import prisma from '@/lib/prisma';
import { getArticleUrl } from '@/lib/routes';
import { sportTitleNeedles, storiesForGame, storyFitsSport, STORY_WINDOW_DAYS, type StoryRef } from './stories';
import type { ScoreGame, SportKey } from './types';

export type LinkedStory = StoryRef & { href: string };

const DAY_MS = 24 * 60 * 60 * 1000;

type StoryRow = {
  id: string;
  title: string;
  slug: string;
  publishedAt: Date | null;
  isPremium: boolean;
  printEditionId: string | null;
  espnEventId: string | null;
};

function toStory(post: StoryRow): LinkedStory {
  return {
    id: post.id,
    title: post.title,
    publishedAt: post.publishedAt ? post.publishedAt.toISOString() : null,
    espnEventId: post.espnEventId,
    href: getArticleUrl(post),
  };
}

const storySelect = {
  id: true,
  title: true,
  slug: true,
  publishedAt: true,
  isPremium: true,
  printEditionId: true,
  espnEventId: true,
} as const;

/** Stories pinned to an event id. Used when the schedule itself is unavailable. */
export async function storiesForEventId(eventId: string): Promise<LinkedStory[]> {
  try {
    const posts = await prisma.post.findMany({
      where: { state: 'PUBLISHED', espnEventId: eventId },
      select: storySelect,
      orderBy: { publishedAt: 'desc' },
      take: 12,
    });
    return posts.map(toStory);
  } catch (error) {
    console.error('[sports] event stories', error instanceof Error ? error.message : 'error');
    return [];
  }
}

export async function linkedStories(game: ScoreGame): Promise<LinkedStory[]> {
  const start = Date.parse(game.start);
  const from = Number.isFinite(start) ? new Date(start - 16 * DAY_MS) : undefined;
  const to = Number.isFinite(start) ? new Date(start + 16 * DAY_MS) : undefined;
  try {
    const posts = await prisma.post.findMany({
      where: {
        state: 'PUBLISHED',
        OR: [
          { espnEventId: game.id },
          {
            category: 'sports',
            OR: [
              { title: { contains: game.opponent, mode: 'insensitive' } },
              ...(from && to ? [{ publishedAt: { gte: from, lte: to } }] : []),
            ],
          },
        ],
      },
      select: storySelect,
      orderBy: { publishedAt: 'desc' },
      take: 40,
    });
    return storiesForGame(game, posts.map(toStory));
  } catch (error) {
    console.error('[sports] stories', error instanceof Error ? error.message : 'error');
    return [];
  }
}

export async function sportStories(
  sport: SportKey,
  games: ScoreGame[],
  otherGames: ScoreGame[] = [],
): Promise<LinkedStory[]> {
  const windowMs = STORY_WINDOW_DAYS * DAY_MS;
  const opponentWindows = games.flatMap((game) => {
    const start = Date.parse(game.start);
    const opponent = game.opponent.trim();
    if (!Number.isFinite(start) || opponent.length < 3) return [];
    return [
      {
        title: { contains: opponent, mode: 'insensitive' as const },
        publishedAt: {
          gte: new Date(start - windowMs),
          lte: new Date(start + windowMs),
        },
      },
    ];
  });
  const eventIds = games.map((game) => game.id).filter(Boolean);
  try {
    const posts = await prisma.post.findMany({
      where: {
        state: 'PUBLISHED',
        category: 'sports',
        OR: [
          ...opponentWindows,
          ...sportTitleNeedles(sport).map((needle) => ({
            title: { contains: needle, mode: 'insensitive' as const },
          })),
          ...(eventIds.length > 0 ? [{ espnEventId: { in: eventIds } }] : []),
        ],
      },
      select: storySelect,
      orderBy: { publishedAt: 'desc' },
      take: 80,
    });
    return posts
      .map(toStory)
      .filter((story) => storyFitsSport(story, sport, games, otherGames))
      .slice(0, 6);
  } catch (error) {
    console.error('[sports] sport stories', error instanceof Error ? error.message : 'error');
    return [];
  }
}
