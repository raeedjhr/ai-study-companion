import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { gradeShortAnswer } from "@/lib/ai";
import { recalculateTopicsMastery } from "@/lib/mastery";
import { stepDifficulty, type Difficulty } from "@/lib/adaptive";

const SubmitExamSchema = z.object({
  answers: z.record(z.string(), z.string()).default({}),
  flaggedIds: z.array(z.string()).optional(),
  remainingSeconds: z.number().int().min(0).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const validated = SubmitExamSchema.safeParse(body);
    if (!validated.success) {
      return NextResponse.json(
        { error: validated.error.issues[0]?.message ?? "Invalid submission payload." },
        { status: 400 }
      );
    }

    const attempt = await prisma.examAttempt.findUnique({
      where: { id },
      include: {
        questions: {
          orderBy: { orderIndex: "asc" },
          include: {
            topic: { select: { id: true, name: true } },
            document: { select: { id: true, title: true } },
          },
        },
      },
    });

    if (!attempt) {
      return NextResponse.json({ error: "Exam attempt not found." }, { status: 404 });
    }

    const flaggedSet = new Set(validated.data.flaggedIds ?? []);
    const touchedTopicIds: string[] = [];
    let totalScore = 0;
    let correctCount = 0;
    let runningDifficulty: Difficulty =
      (attempt.currentDifficulty as Difficulty) || "medium";
    const outcomes: boolean[] = [];

    const gradedQuestions = [];
    for (const q of attempt.questions) {
      const userAnswer = (validated.data.answers[q.id] ?? q.userAnswer ?? "").trim();
      let isCorrect = false;
      let score = 0;
      let aiFeedback: string | null = null;

      if (q.type === "mcq") {
        isCorrect =
          userAnswer.length > 0 &&
          userAnswer.toLowerCase() === q.correctAnswer.trim().toLowerCase();
        score = isCorrect ? 1 : 0;
        aiFeedback = isCorrect
          ? `Correct! ${q.explanation}`
          : userAnswer
          ? `Incorrect. The correct answer is "${q.correctAnswer}".`
          : `Unanswered. The correct answer is "${q.correctAnswer}".`;
      } else {
        const graded = await gradeShortAnswer({
          prompt: q.prompt,
          userAnswer,
          correctAnswer: q.correctAnswer,
          rubric: q.rubric,
          pageNumber: q.pageNumber,
        });
        isCorrect = graded.isCorrect;
        score = graded.score;
        aiFeedback = graded.feedback;
      }

      outcomes.push(isCorrect);
      runningDifficulty = stepDifficulty(runningDifficulty, outcomes);
      totalScore += score;
      if (isCorrect) correctCount += 1;
      if (q.topicId) touchedTopicIds.push(q.topicId);

      gradedQuestions.push(
        prisma.examQuestion.update({
          where: { id: q.id },
          data: {
            userAnswer,
            isFlagged: validated.data.flaggedIds ? flaggedSet.has(q.id) : q.isFlagged,
            isCorrect,
            score,
            aiFeedback,
          },
          include: {
            topic: { select: { id: true, name: true } },
            document: { select: { id: true, title: true } },
          },
        })
      );
    }

    const updatedQuestions = await prisma.$transaction(gradedQuestions);
    const scorePercent =
      attempt.questions.length > 0
        ? Number(((totalScore / attempt.questions.length) * 100).toFixed(1))
        : 0;

    const updatedAttempt = await prisma.examAttempt.update({
      where: { id: attempt.id },
      data: {
        status: "completed",
        scorePercent,
        correctCount,
        currentDifficulty: runningDifficulty,
        remainingSeconds: validated.data.remainingSeconds ?? attempt.remainingSeconds,
        completedAt: new Date(),
      },
    });

    await recalculateTopicsMastery(touchedTopicIds);

    return NextResponse.json({
      exam: {
        id: updatedAttempt.id,
        title: updatedAttempt.title,
        mode: updatedAttempt.mode,
        scopeMode: updatedAttempt.scopeMode,
        slideStart: updatedAttempt.slideStart,
        slideEnd: updatedAttempt.slideEnd,
        documentIds: JSON.parse(updatedAttempt.documentIdsJson || "[]") as string[],
        focusTopicId: updatedAttempt.focusTopicId,
        questionCount: updatedAttempt.questionCount,
        durationSeconds: updatedAttempt.durationSeconds,
        remainingSeconds: updatedAttempt.remainingSeconds,
        status: updatedAttempt.status,
        scorePercent: updatedAttempt.scorePercent,
        correctCount: updatedAttempt.correctCount,
        currentDifficulty: updatedAttempt.currentDifficulty,
        startedAt: updatedAttempt.startedAt,
        completedAt: updatedAttempt.completedAt,
        questions: updatedQuestions.map((q) => ({
          id: q.id,
          documentId: q.documentId,
          documentTitle: q.document.title,
          topicId: q.topicId,
          topicName: q.topic?.name ?? "General",
          orderIndex: q.orderIndex,
          type: q.type,
          difficulty: q.difficulty,
          prompt: q.prompt,
          options: q.optionsJson ? (JSON.parse(q.optionsJson) as string[]) : null,
          correctAnswer: q.correctAnswer,
          rubric: q.rubric,
          explanation: q.explanation,
          pageNumber: q.pageNumber,
          userAnswer: q.userAnswer,
          isFlagged: q.isFlagged,
          isCorrect: q.isCorrect,
          score: q.score,
          aiFeedback: q.aiFeedback,
        })),
      },
    });
  } catch (err) {
    console.error("POST /api/exams/[id]/submit failed:", err);
    return NextResponse.json(
      { error: "Failed to grade and submit exam." },
      { status: 500 }
    );
  }
}
