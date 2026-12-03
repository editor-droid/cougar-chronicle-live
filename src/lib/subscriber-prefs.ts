/**
 * Who should get an email for this post.
 *
 * Account checkboxes: News, Campus, Politics, Faith, Sports, Opinion.
 * Posts use `format` (news | opinion) plus a topic `category`
 * (campus | politics | family | faith | sports | news | …).
 *
 * Opinion format always maps to Opinion, even if the topic is campus, politics, or sports.
 * Campus / Politics / Faith / Sports only apply to news-format stories in those sections.
 * Family and leftover news-format topics stay under News.
 *
 * Breaking and America 250 skip the topic filter.
 */

export type TopicPref =
  | 'wantsNews'
  | 'wantsCampus'
  | 'wantsPolitics'
  | 'wantsFaith'
  | 'wantsSports'
  | 'wantsOpinion';

export type SubscriberTopicPrefs = Partial<Record<TopicPref, boolean | null>>;

export type SubscriberPrefs = {
  wantsNews: boolean;
  wantsCampus: boolean;
  wantsPolitics: boolean;
  wantsFaith: boolean;
  wantsSports: boolean;
  wantsOpinion: boolean;
  wantsVideos: boolean;
  wantsDigest: boolean;
  wantsInstant: boolean;
  wantsBreaking: boolean;
};

export function topicPrefForPost(post: {
  category?: string | null;
  format?: string | null;
}): TopicPref {
  const cat = (post.category || '').toLowerCase();
  const fmt = (post.format || '').toLowerCase();
  if (fmt === 'opinion' || cat === 'opinion') return 'wantsOpinion';
  if (cat === 'faith') return 'wantsFaith';
  if (cat === 'campus') return 'wantsCampus';
  if (cat === 'politics') return 'wantsPolitics';
  if (cat === 'sports') return 'wantsSports';
  return 'wantsNews';
}

/** Stable group for the weekly digest. Same mask means the same story list. */
export function digestAudienceMask(
  sub: SubscriberTopicPrefs & { wantsVideos?: boolean | null }
): number {
  let mask = 0;
  if (sub.wantsNews) mask |= 1;
  if (sub.wantsCampus) mask |= 2;
  if (sub.wantsPolitics) mask |= 4;
  if (sub.wantsFaith) mask |= 8;
  if (sub.wantsOpinion) mask |= 16;
  if (sub.wantsVideos) mask |= 32;
  if (sub.wantsSports) mask |= 64;
  return mask;
}

export function subscriberMatchesPost(
  sub: SubscriberTopicPrefs,
  post: {
    category?: string | null;
    format?: string | null;
    isBreaking?: boolean | null;
    isAmerica250?: boolean | null;
  }
): boolean {
  if (post.isAmerica250 || post.isBreaking) return true;
  return !!sub[topicPrefForPost(post)];
}

export function subscriberWhereForPost(post: {
  category?: string | null;
  format?: string | null;
  isBreaking?: boolean | null;
  isAmerica250?: boolean | null;
}) {
  const where: {
    isActive: true;
    wantsInstant?: true;
    wantsNews?: true;
    wantsCampus?: true;
    wantsPolitics?: true;
    wantsFaith?: true;
    wantsSports?: true;
    wantsOpinion?: true;
    OR?: Array<{ wantsInstant: true } | { wantsBreaking: true }>;
  } = { isActive: true };

  if (post.isBreaking) {
    where.OR = [{ wantsInstant: true }, { wantsBreaking: true }];
  } else {
    where.wantsInstant = true;
  }

  // America 250 and breaking skip topic filters — they go to the matching cadence list.
  if (post.isAmerica250 || post.isBreaking) return where;

  where[topicPrefForPost(post)] = true;
  return where;
}

/** Null means this story does not email the subscriber list. */
export function subscriberListWhereForPost(post: {
  category?: string | null;
  format?: string | null;
  isBreaking?: boolean | null;
  isAmerica250?: boolean | null;
  emailSubscribers?: boolean | null;
}) {
  if (post.emailSubscribers === false) return null;
  return subscriberWhereForPost(post);
}

export function prefsFromForm(formData: FormData): SubscriberPrefs {
  const on = (name: keyof SubscriberPrefs) => formData.get(name) === 'on';
  return {
    wantsNews: on('wantsNews'),
    wantsCampus: on('wantsCampus'),
    wantsPolitics: on('wantsPolitics'),
    wantsFaith: on('wantsFaith'),
    wantsSports: on('wantsSports'),
    wantsOpinion: on('wantsOpinion'),
    wantsVideos: on('wantsVideos'),
    wantsDigest: on('wantsDigest'),
    wantsInstant: on('wantsInstant'),
    wantsBreaking: on('wantsBreaking'),
  };
}

export function prefsActive(prefs: SubscriberPrefs): boolean {
  return (
    prefs.wantsNews ||
    prefs.wantsCampus ||
    prefs.wantsPolitics ||
    prefs.wantsFaith ||
    prefs.wantsSports ||
    prefs.wantsOpinion ||
    prefs.wantsVideos ||
    prefs.wantsDigest ||
    prefs.wantsInstant ||
    prefs.wantsBreaking
  );
}
