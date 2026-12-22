export type ReviewRating = "again" | "hard" | "good" | "easy";

export const RATING_TO_QUALITY: Record<ReviewRating, 1 | 3 | 4 | 5> = {
  again: 1,
  hard: 3,
  good: 4,
  easy: 5,
};

export const INITIAL_EASE_FACTOR = 2.5;
export const MIN_EASE_FACTOR = 1.3;
const MS_PER_DAY = 86_400_000;

export interface SM2State {
  repetitions: number;
  interval: number;
  easeFactor: number;
}

export interface SM2Result extends SM2State {
  quality: number;
  nextReviewDate: Date;
}

/**
 * Pure implementation of the SuperMemo-2 (SM-2) spaced-repetition algorithm.
 *
 * Quality mapping:
 * - Again -> 1 (resets repetitions to 0, schedules 1-day retry)
 * - Hard  -> 3
 * - Good  -> 4
 * - Easy  -> 5
 */
export function calculateSM2(
  state: SM2State,
  rating: ReviewRating,
  now: Date = new Date()
): SM2Result {
  const quality = RATING_TO_QUALITY[rating];
  let repetitions = Math.max(0, Math.floor(state.repetitions));
  let interval = Math.max(0, state.interval);
  let easeFactor =
    Number.isFinite(state.easeFactor) && state.easeFactor >= MIN_EASE_FACTOR
      ? state.easeFactor
      : INITIAL_EASE_FACTOR;

  if (quality < 3) {
    repetitions = 0;
    interval = 1;
  } else {
    if (repetitions === 0) {
      interval = 1;
    } else if (repetitions === 1) {
      interval = 6;
    } else {
      interval = Math.max(1, Math.round(interval * easeFactor));
    }
    repetitions += 1;
  }

  // Standard SM-2 ease-factor update formula with 1.3 lower bound
  const delta = 0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02);
  easeFactor = Math.max(MIN_EASE_FACTOR, Number((easeFactor + delta).toFixed(4)));

  const nextReviewDate = new Date(now.getTime() + interval * MS_PER_DAY);

  return {
    repetitions,
    interval,
    easeFactor,
    quality,
    nextReviewDate,
  };
}

export function previewIntervals(
  state: SM2State,
  now: Date = new Date()
): Record<ReviewRating, number> {
  return {
    again: calculateSM2(state, "again", now).interval,
    hard: calculateSM2(state, "hard", now).interval,
    good: calculateSM2(state, "good", now).interval,
    easy: calculateSM2(state, "easy", now).interval,
  };
}

export function formatIntervalLabel(days: number): string {
  if (days <= 0) return "Today";
  if (days === 1) return "1d";
  if (days < 30) return `${days}d`;
  const months = Math.round(days / 30);
  return `${months}mo`;
}

export function isCardDue(nextReviewDate: Date | string, now: Date = new Date()): boolean {
  const due = typeof nextReviewDate === "string" ? new Date(nextReviewDate) : nextReviewDate;
  return due.getTime() <= now.getTime();
}

export function computeRetentionScore(
  cards: Array<{ totalReviews: number; correctReviews: number }>
): { retention: number; hasReviews: boolean } {
  let total = 0;
  let correct = 0;
  for (const card of cards) {
    total += Math.max(0, card.totalReviews);
    correct += Math.max(0, card.correctReviews);
  }
  if (total === 0) {
    return { retention: 0, hasReviews: false };
  }
  return {
    retention: Math.min(100, Math.max(0, Math.round((correct / total) * 100))),
    hasReviews: true,
  };
}
