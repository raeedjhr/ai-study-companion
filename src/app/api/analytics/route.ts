import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getProviderStatus } from "@/lib/ai";
import { isCardDue } from "@/lib/sm2";

function toDayKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function computeStudyStreak(activityDates: Date[]): number {
  if (activityDates.length === 0) return 0;
  const activeDays = new Set(activityDates.map(toDayKey));

  const today = new Date();
  let cursor = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
  );

  // Allow streak to stay alive if user studied yesterday (before studying today)
  if (!activeDays.has(toDayKey(cursor))) {
    cursor = new Date(cursor.getTime() - 86_400_000);
    if (!activeDays.has(toDayKey(cursor))) return 0;
  }

  let streak = 0;
  while (activeDays.has(toDayKey(cursor))) {
    streak += 1;
    cursor = new Date(cursor.getTime() - 86_400_000);
  }
  return streak;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const documentId = searchParams.get("documentId") || undefined;

    const [topics, flashcards, allReviewedCards, completedExams] = await Promise.all([
      prisma.topic.findMany({
        where: documentId ? { documentId } : undefined,
        orderBy: { masteryScore: "asc" },
        include: {
          document: { select: { id: true, title: true } },
          flashcards: { select: { nextReviewDate: true, totalReviews: true, correctReviews: true } },
          examQuestions: {
            where: { examAttempt: { status: "completed" }, score: { not: null } },
            select: { score: true },
          },
        },
      }),
      prisma.flashcard.findMany({
        where: documentId ? { documentId } : undefined,
        select: { nextReviewDate: true, totalReviews: true, correctReviews: true },
      }),
      prisma.flashcard.findMany({
        where: { lastReviewedAt: { not: null } },
        select: { lastReviewedAt: true },
      }),
      prisma.examAttempt.findMany({
        where: { status: "completed", scorePercent: { not: null } },
        orderBy: { completedAt: "asc" },
        select: {
          id: true,
          title: true,
          mode: true,
          documentIdsJson: true,
          scorePercent: true,
          questionCount: true,
          completedAt: true,
        },
      }),
    ]);

    const filteredExams = documentId
      ? completedExams.filter((e) => {
          const ids = JSON.parse(e.documentIdsJson || "[]") as string[];
          return ids.includes(documentId);
        })
      : completedExams;

    const now = new Date();
    const dueFlashcards = flashcards.filter((fc) =>
      isCardDue(fc.nextReviewDate, now)
    ).length;

    const averageExamScore =
      filteredExams.length > 0
        ? Number(
            (
              filteredExams.reduce((s, e) => s + (e.scorePercent ?? 0), 0) /
              filteredExams.length
            ).toFixed(1)
          )
        : null;

    const activityDates: Date[] = [];
    for (const c of allReviewedCards) {
      if (c.lastReviewedAt) activityDates.push(c.lastReviewedAt);
    }
    for (const e of completedExams) {
      if (e.completedAt) activityDates.push(e.completedAt);
    }
    const studyStreak = computeStudyStreak(activityDates);

    const radarData = topics.map((t) => {
      const quizTotal = t.examQuestions.length;
      const quizCorrect = t.examQuestions.reduce((s, q) => s + (q.score ?? 0), 0);
      const quizAccuracy =
        quizTotal > 0 ? Math.round((quizCorrect / quizTotal) * 100) : null;
      const dueCount = t.flashcards.filter((f) =>
        isCardDue(f.nextReviewDate, now)
      ).length;
      const shortName =
        t.name.length > 18 ? `${t.name.slice(0, 16).trim()}…` : t.name;

      return {
        topicId: t.id,
        documentId: t.documentId,
        documentTitle: t.document.title,
        topic: shortName,
        fullName: t.name,
        description: t.description,
        mastery: Math.round(t.masteryScore),
        quizAccuracy,
        quizAttempts: quizTotal,
        flashcardCount: t.flashcards.length,
        dueCount,
        sourcePages: JSON.parse(t.sourcePagesJson || "[]") as number[],
      };
    });

    const weakestTopic = radarData.length > 0 ? radarData[0] : null;

    const scoreTrend = filteredExams.map((e, idx) => ({
      index: idx + 1,
      id: e.id,
      label: e.completedAt
        ? e.completedAt.toLocaleDateString("en-US", { month: "short", day: "numeric" })
        : `Exam ${idx + 1}`,
      title: e.title,
      score: Math.round(e.scorePercent ?? 0),
      mode: e.mode,
    }));

    return NextResponse.json({
      kpis: {
        dueFlashcards,
        totalFlashcards: flashcards.length,
        averageExamScore,
        completedExamsCount: filteredExams.length,
        studyStreak,
        weakestTopic,
      },
      radarData,
      scoreTrend,
      provider: getProviderStatus(),
    });
  } catch (err) {
    console.error("GET /api/analytics failed:", err);
    return NextResponse.json(
      { error: "Failed to compute analytics." },
      { status: 500 }
    );
  }
}
