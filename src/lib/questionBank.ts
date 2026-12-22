import type { Difficulty } from "./adaptive";
import { formatCitation } from "./citations";
import type { SourceKind } from "./slideStudyEngine";

export type BloomLevel = "Recall" | "Comprehension" | "Application" | "Analysis";

export interface CuratedLecturerQuestion {
  id: string;
  pageNumber: number;
  topicHint: string;
  type: "mcq" | "short_answer";
  difficulty: Difficulty;
  bloomLevel: BloomLevel;
  prompt: string;
  options: string[] | null;
  correctAnswer: string;
  rubric: string | null;
  explanation: string;
}

export type SubjectQuestionBank = Record<string, CuratedLecturerQuestion[]>;

export interface SelectedLecturerQuestion {
  type: "mcq" | "short_answer";
  difficulty: Difficulty;
  prompt: string;
  options: string[] | null;
  correctAnswer: string;
  rubric: string | null;
  explanation: string;
  pageNumber: number;
  topicHint: string;
  bloomLevel: BloomLevel;
}

function seededShuffle<T>(items: T[], seed: number): T[] {
  const copy = [...items];
  let s = Math.abs(Math.floor(seed)) % 2147483647;
  if (s <= 0) s = 1337;
  for (let i = copy.length - 1; i > 0; i--) {
    s = (s * 48271) % 2147483647;
    const j = s % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function normalizeExplanationCitation(
  explanation: string,
  pageNumber: number,
  sourceType: SourceKind
): string {
  const cite = formatCitation(pageNumber, sourceType);
  const replaced = explanation
    .trim()
    .replace(/\[(?:p\.|page|slide)\s*(\d+)\]/gi, (_m, n) =>
      formatCitation(Number(n), sourceType)
    );
  if (/\[(?:p\.|page|slide)\s*\d+\]/i.test(replaced)) {
    return replaced;
  }
  return `${replaced} ${cite}`;
}

function spreadByPage<T extends { pageNumber: number }>(
  items: T[],
  count: number
): T[] {
  if (items.length <= count) return [...items];
  const byPage = new Map<number, T[]>();
  for (const item of items) {
    const arr = byPage.get(item.pageNumber) ?? [];
    arr.push(item);
    byPage.set(item.pageNumber, arr);
  }
  const pages = Array.from(byPage.keys()).sort((a, b) => a - b);
  const picked: T[] = [];
  let round = 0;
  while (picked.length < count) {
    let addedInRound = false;
    for (const p of pages) {
      const bucket = byPage.get(p);
      if (bucket && round < bucket.length) {
        picked.push(bucket[round]);
        addedInRound = true;
        if (picked.length >= count) break;
      }
    }
    if (!addedInRound) break;
    round += 1;
  }
  return picked;
}

function difficultyDistance(a: Difficulty, b: Difficulty): number {
  const order: Record<Difficulty, number> = { easy: 0, medium: 1, hard: 2 };
  return Math.abs(order[a] - order[b]);
}

/**
 * Selects balanced, lecturer-grade curated questions for a document,
 * honoring scope filters, MCQ/short-answer balance, page spread, and shuffled options.
 */
export function selectCuratedQuestions(params: {
  bankForDoc: CuratedLecturerQuestion[];
  count: number;
  scopeMode: "all_slides" | "slide_range" | "topic_focus";
  slideStart?: number | null;
  slideEnd?: number | null;
  allowedPages?: number[];
  targetDifficulty?: Difficulty;
  sourceType: SourceKind;
  seed?: number;
  excludePrompts?: Set<string>;
}): SelectedLecturerQuestion[] {
  const {
    bankForDoc,
    count,
    scopeMode,
    slideStart,
    slideEnd,
    allowedPages,
    targetDifficulty,
    sourceType,
    seed = Date.now(),
    excludePrompts,
  } = params;

  if (!Array.isArray(bankForDoc) || bankForDoc.length === 0 || count <= 0) {
    return [];
  }

  let pool = bankForDoc.filter(
    (q) => !excludePrompts || !excludePrompts.has(q.prompt.trim().toLowerCase())
  );
  if (pool.length === 0) return [];

  if (scopeMode === "slide_range") {
    const start = Math.max(1, slideStart ?? 1);
    const end = Math.max(start, slideEnd ?? Number.MAX_SAFE_INTEGER);
    const inRange = pool.filter((q) => q.pageNumber >= start && q.pageNumber <= end);
    if (inRange.length > 0) {
      pool = inRange;
    } else {
      // No curated question strictly inside that narrow range; leave empty so caller falls back
      return [];
    }
  } else if (scopeMode === "topic_focus" && allowedPages && allowedPages.length > 0) {
    const pageSet = new Set(allowedPages);
    const exact = pool.filter((q) => pageSet.has(q.pageNumber));
    if (exact.length > 0) {
      pool = exact;
    } else {
      // Expand to nearest pages in the document so topic drills stay lecturer-grade
      const avgTarget =
        allowedPages.reduce((sum, p) => sum + p, 0) / allowedPages.length;
      pool = [...pool].sort(
        (a, b) => Math.abs(a.pageNumber - avgTarget) - Math.abs(b.pageNumber - avgTarget)
      );
      const nearestSlice = pool.slice(0, Math.max(count * 2, 4));
      pool = nearestSlice;
    }
  }

  const mcqs = seededShuffle(
    pool.filter((q) => q.type === "mcq"),
    seed + 11
  );
  const shortAnswers = seededShuffle(
    pool.filter((q) => q.type === "short_answer"),
    seed + 37
  );

  const sortByDifficulty = (arr: CuratedLecturerQuestion[]) => {
    if (!targetDifficulty) return arr;
    return [...arr].sort(
      (a, b) =>
        difficultyDistance(a.difficulty, targetDifficulty) -
        difficultyDistance(b.difficulty, targetDifficulty)
    );
  };

  const orderedMcqs = sortByDifficulty(mcqs);
  const orderedShort = sortByDifficulty(shortAnswers);

  // Target ~75-80% MCQ, ~20-25% Short Answer when both exist
  const desiredShort =
    orderedShort.length > 0 && count >= 4
      ? Math.min(orderedShort.length, Math.max(1, Math.round(count * 0.22)))
      : orderedShort.length > 0 && orderedMcqs.length === 0
      ? Math.min(orderedShort.length, count)
      : 0;
  const desiredMcq = Math.min(orderedMcqs.length, count - desiredShort);

  const chosenMcqs = spreadByPage(orderedMcqs, desiredMcq);
  const chosenShort = spreadByPage(orderedShort, desiredShort);

  let combined: CuratedLecturerQuestion[] = [...chosenMcqs, ...chosenShort];

  // Top up if one bucket had fewer items than desired
  if (combined.length < count) {
    const usedIds = new Set(combined.map((q) => q.id));
    const leftovers = seededShuffle(
      pool.filter((q) => !usedIds.has(q.id)),
      seed + 73
    );
    combined = [...combined, ...leftovers.slice(0, count - combined.length)];
  }

  // Interleave so MCQs appear first and short answers are spaced naturally
  const finalOrdered: CuratedLecturerQuestion[] = [];
  const cMcq = combined.filter((q) => q.type === "mcq");
  const cSa = combined.filter((q) => q.type === "short_answer");
  let mi = 0;
  let si = 0;
  while (mi < cMcq.length || si < cSa.length) {
    // Place 3 MCQs then 1 Short Answer when both remain
    for (let k = 0; k < 3 && mi < cMcq.length; k++) {
      finalOrdered.push(cMcq[mi++]);
    }
    if (si < cSa.length) {
      finalOrdered.push(cSa[si++]);
    }
  }

  return finalOrdered.slice(0, count).map((q, idx) => {
    const shuffledOptions =
      q.type === "mcq" && Array.isArray(q.options)
        ? seededShuffle(q.options, seed + idx * 97 + q.pageNumber * 13)
        : null;

    return {
      type: q.type,
      difficulty: q.difficulty,
      prompt: q.prompt.trim(),
      options: shuffledOptions,
      correctAnswer: q.correctAnswer.trim(),
      rubric: q.type === "short_answer" ? (q.rubric?.trim() ?? null) : null,
      explanation: normalizeExplanationCitation(q.explanation, q.pageNumber, sourceType),
      pageNumber: q.pageNumber,
      topicHint: q.topicHint,
      bloomLevel: q.bloomLevel,
    };
  });
}
