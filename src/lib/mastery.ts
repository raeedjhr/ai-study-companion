import { prisma } from "./db";
import { calculateTopicMastery } from "./adaptive";
import { computeRetentionScore } from "./sm2";

export async function recalculateTopicMastery(topicId: string): Promise<number> {
  const [questions, flashcards] = await Promise.all([
    prisma.examQuestion.findMany({
      where: {
        topicId,
        examAttempt: { status: "completed" },
        score: { not: null },
      },
      select: { score: true },
    }),
    prisma.flashcard.findMany({
      where: { topicId },
      select: { totalReviews: true, correctReviews: true },
    }),
  ]);

  const quizTotal = questions.length;
  const quizCorrect = questions.reduce((sum, q) => sum + (q.score ?? 0), 0);
  const { retention, hasReviews } = computeRetentionScore(flashcards);

  const masteryScore = calculateTopicMastery({
    quizCorrect,
    quizTotal,
    flashcardRetention: retention,
    hasFlashcardReviews: hasReviews,
  });

  await prisma.topic.update({
    where: { id: topicId },
    data: { masteryScore },
  });

  return masteryScore;
}

export async function recalculateTopicsMastery(topicIds: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(topicIds.filter(Boolean)));
  await Promise.all(uniqueIds.map((id) => recalculateTopicMastery(id)));
}
