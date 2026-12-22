export type Difficulty = "easy" | "medium" | "hard";

export interface TopicMasteryInput {
  id: string;
  name: string;
  masteryScore: number;
}

export interface TopicWeight {
  topicId: string;
  name: string;
  masteryScore: number;
  weight: number;
}

export interface TopicAllocation {
  topicId: string;
  count: number;
}

const DIFFICULTY_ORDER: Difficulty[] = ["easy", "medium", "hard"];

/**
 * Computes inverse-mastery sampling weights so weaker topics are prioritized.
 * When `focusTopicId` is provided:
 * - If `strictFocus` is true, 100% weight goes to that topic.
 * - Otherwise, the focused topic gets a strong boost while keeping some variety.
 */
export function computeTopicWeights(
  topics: TopicMasteryInput[],
  focusTopicId?: string | null,
  strictFocus = false
): TopicWeight[] {
  if (topics.length === 0) return [];

  const hasFocus = Boolean(focusTopicId && topics.some((t) => t.id === focusTopicId));

  if (hasFocus && strictFocus) {
    return topics.map((t) => ({
      topicId: t.id,
      name: t.name,
      masteryScore: t.masteryScore,
      weight: t.id === focusTopicId ? 1 : 0,
    }));
  }

  return topics.map((t) => {
    const clampedMastery = Math.min(100, Math.max(0, t.masteryScore));
    const baseWeight = Math.pow(Math.max(5, 105 - clampedMastery), 1.5);
    const boost = hasFocus && t.id === focusTopicId ? 4 : 1;
    return {
      topicId: t.id,
      name: t.name,
      masteryScore: clampedMastery,
      weight: baseWeight * boost,
    };
  });
}

/**
 * Deterministically allocates `questionCount` questions across topics using the
 * largest-remainder method weighted by inverse topic mastery.
 * The returned counts always sum exactly to `questionCount` (when topics exist).
 */
export function allocateQuestionsByTopic(
  topics: TopicMasteryInput[],
  questionCount: number,
  focusTopicId?: string | null,
  strictFocus = false
): TopicAllocation[] {
  const count = Math.max(0, Math.floor(questionCount));
  if (topics.length === 0 || count === 0) return [];

  const weights = computeTopicWeights(topics, focusTopicId, strictFocus);
  const totalWeight = weights.reduce((sum, w) => sum + w.weight, 0);
  if (totalWeight <= 0) {
    return [{ topicId: topics[0].id, count }];
  }

  const exact = weights.map((w) => {
    const raw = (w.weight / totalWeight) * count;
    return {
      topicId: w.topicId,
      floor: Math.floor(raw),
      remainder: raw - Math.floor(raw),
      weight: w.weight,
    };
  });

  let remaining = count - exact.reduce((sum, e) => sum + e.floor, 0);
  const sortedByRemainder = [...exact].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder;
    return b.weight - a.weight;
  });

  for (let i = 0; i < sortedByRemainder.length && remaining > 0; i++) {
    sortedByRemainder[i].floor += 1;
    remaining -= 1;
  }

  return exact
    .filter((e) => e.floor > 0)
    .map((e) => ({ topicId: e.topicId, count: e.floor }));
}

/**
 * Dynamically adjusts question difficulty based on the user's rolling accuracy streak.
 * - Last 2 both correct -> step up (easy -> medium -> hard)
 * - Last 2 both incorrect OR <= 1 correct in last 3 -> step down (hard -> medium -> easy)
 * - Otherwise keep current difficulty
 */
export function stepDifficulty(
  current: Difficulty,
  recentOutcomes: boolean[]
): Difficulty {
  const idx = DIFFICULTY_ORDER.indexOf(current);
  if (recentOutcomes.length < 2) return current;

  const last2 = recentOutcomes.slice(-2);
  if (last2[0] && last2[1]) {
    return DIFFICULTY_ORDER[Math.min(DIFFICULTY_ORDER.length - 1, idx + 1)];
  }
  if (!last2[0] && !last2[1]) {
    return DIFFICULTY_ORDER[Math.max(0, idx - 1)];
  }

  if (recentOutcomes.length >= 3) {
    const last3Correct = recentOutcomes.slice(-3).filter(Boolean).length;
    if (last3Correct <= 1) {
      return DIFFICULTY_ORDER[Math.max(0, idx - 1)];
    }
  }

  return current;
}

export interface MasteryCalculationInput {
  quizCorrect: number;
  quizTotal: number;
  flashcardRetention: number;
  hasFlashcardReviews: boolean;
}

/**
 * Combines quiz accuracy (65% weight) and SM-2 flashcard retention (35% weight)
 * into a 0–100% topic mastery score.
 */
export function calculateTopicMastery({
  quizCorrect,
  quizTotal,
  flashcardRetention,
  hasFlashcardReviews,
}: MasteryCalculationInput): number {
  const hasQuiz = quizTotal > 0;
  const quizAccuracy = hasQuiz
    ? Math.min(100, Math.max(0, (quizCorrect / quizTotal) * 100))
    : 0;
  const fcRetention = Math.min(100, Math.max(0, flashcardRetention));

  if (hasQuiz && hasFlashcardReviews) {
    return Math.round(quizAccuracy * 0.65 + fcRetention * 0.35);
  }
  if (hasQuiz) {
    return Math.round(quizAccuracy);
  }
  if (hasFlashcardReviews) {
    return Math.round(fcRetention);
  }
  return 0;
}
