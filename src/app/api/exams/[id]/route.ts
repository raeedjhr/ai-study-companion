import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { stepDifficulty, type Difficulty } from "@/lib/adaptive";
import { gradeShortAnswer } from "@/lib/ai";

const SaveProgressSchema = z.object({
  action: z.literal("save_progress"),
  answers: z.record(z.string(), z.string()).optional(),
  flaggedIds: z.array(z.string()).optional(),
  remainingSeconds: z.number().int().min(0).optional(),
});

const CheckAdaptiveSchema = z.object({
  action: z.literal("check_adaptive"),
  questionId: z.string().min(1),
  answer: z.string(),
});

function formatExamAttempt(attempt: {
  id: string;
  title: string;
  mode: string;
  scopeMode: string;
  slideStart: number | null;
  slideEnd: number | null;
  documentIdsJson: string;
  focusTopicId: string | null;
  questionCount: number;
  durationSeconds: number;
  remainingSeconds: number | null;
  status: string;
  scorePercent: number | null;
  correctCount: number;
  currentDifficulty: string;
  startedAt: Date;
  completedAt: Date | null;
  questions: Array<{
    id: string;
    documentId: string;
    topicId: string | null;
    orderIndex: number;
    type: string;
    difficulty: string;
    prompt: string;
    optionsJson: string | null;
    correctAnswer: string;
    rubric: string | null;
    explanation: string;
    pageNumber: number;
    userAnswer: string | null;
    isFlagged: boolean;
    isCorrect: boolean | null;
    aiFeedback: string | null;
    score: number | null;
    topic: { id: string; name: string } | null;
    document: { id: string; title: string };
  }>;
}) {
  const revealAnswers = attempt.status === "completed";
  return {
    id: attempt.id,
    title: attempt.title,
    mode: attempt.mode,
    scopeMode: attempt.scopeMode,
    slideStart: attempt.slideStart,
    slideEnd: attempt.slideEnd,
    documentIds: JSON.parse(attempt.documentIdsJson || "[]") as string[],
    focusTopicId: attempt.focusTopicId,
    questionCount: attempt.questionCount,
    durationSeconds: attempt.durationSeconds,
    remainingSeconds: attempt.remainingSeconds,
    status: attempt.status,
    scorePercent: attempt.scorePercent,
    correctCount: attempt.correctCount,
    currentDifficulty: attempt.currentDifficulty,
    startedAt: attempt.startedAt,
    completedAt: attempt.completedAt,
    questions: attempt.questions.map((q) => {
      const checkedInAdaptive = attempt.mode === "adaptive" && q.isCorrect !== null;
      const showDetail = revealAnswers || checkedInAdaptive;
      return {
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
        pageNumber: q.pageNumber,
        userAnswer: q.userAnswer,
        isFlagged: q.isFlagged,
        isCorrect: q.isCorrect,
        score: q.score,
        aiFeedback: showDetail ? q.aiFeedback : null,
        correctAnswer: showDetail ? q.correctAnswer : null,
        rubric: showDetail ? q.rubric : null,
        explanation: showDetail ? q.explanation : null,
      };
    }),
  };
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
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

    return NextResponse.json({ exam: formatExamAttempt(attempt) });
  } catch (err) {
    console.error("GET /api/exams/[id] failed:", err);
    return NextResponse.json({ error: "Failed to load exam." }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();

    const attempt = await prisma.examAttempt.findUnique({
      where: { id },
      include: { questions: { orderBy: { orderIndex: "asc" } } },
    });
    if (!attempt) {
      return NextResponse.json({ error: "Exam attempt not found." }, { status: 404 });
    }

    if (body?.action === "check_adaptive") {
      const validated = CheckAdaptiveSchema.safeParse(body);
      if (!validated.success) {
        return NextResponse.json({ error: "Invalid adaptive check request." }, { status: 400 });
      }

      const q = attempt.questions.find((item) => item.id === validated.data.questionId);
      if (!q) {
        return NextResponse.json({ error: "Question not found." }, { status: 404 });
      }

      let isCorrect = false;
      let score = 0;
      let aiFeedback: string | null = null;

      if (q.type === "mcq") {
        isCorrect =
          validated.data.answer.trim().toLowerCase() ===
          q.correctAnswer.trim().toLowerCase();
        score = isCorrect ? 1 : 0;
        aiFeedback = isCorrect
          ? `Correct! ${q.explanation}`
          : `Incorrect. Correct answer: "${q.correctAnswer}". ${q.explanation}`;
      } else {
        const graded = await gradeShortAnswer({
          prompt: q.prompt,
          userAnswer: validated.data.answer,
          correctAnswer: q.correctAnswer,
          rubric: q.rubric,
          pageNumber: q.pageNumber,
        });
        isCorrect = graded.isCorrect;
        score = graded.score;
        aiFeedback = graded.feedback;
      }

      await prisma.examQuestion.update({
        where: { id: q.id },
        data: {
          userAnswer: validated.data.answer,
          isCorrect,
          score,
          aiFeedback,
        },
      });

      const recentOutcomes = attempt.questions
        .map((item) => (item.id === q.id ? isCorrect : item.isCorrect))
        .filter((v): v is boolean => v !== null);

      const nextDifficulty = stepDifficulty(
        (attempt.currentDifficulty as Difficulty) || "medium",
        recentOutcomes
      );

      await prisma.examAttempt.update({
        where: { id: attempt.id },
        data: { currentDifficulty: nextDifficulty },
      });

      return NextResponse.json({
        questionId: q.id,
        isCorrect,
        score,
        aiFeedback,
        correctAnswer: q.correctAnswer,
        explanation: q.explanation,
        currentDifficulty: nextDifficulty,
      });
    }

    const validated = SaveProgressSchema.safeParse(body);
    if (!validated.success) {
      return NextResponse.json({ error: "Invalid progress payload." }, { status: 400 });
    }

    if (validated.data.remainingSeconds !== undefined) {
      await prisma.examAttempt.update({
        where: { id },
        data: { remainingSeconds: validated.data.remainingSeconds },
      });
    }

    const flaggedSet = new Set(validated.data.flaggedIds ?? []);
    const updates = [];
    for (const q of attempt.questions) {
      const nextAns = validated.data.answers?.[q.id];
      const nextFlag = validated.data.flaggedIds ? flaggedSet.has(q.id) : q.isFlagged;
      if (nextAns !== undefined || nextFlag !== q.isFlagged) {
        updates.push(
          prisma.examQuestion.update({
            where: { id: q.id },
            data: {
              ...(nextAns !== undefined ? { userAnswer: nextAns } : {}),
              isFlagged: nextFlag,
            },
          })
        );
      }
    }
    if (updates.length > 0) {
      await prisma.$transaction(updates);
    }

    return NextResponse.json({ saved: true });
  } catch (err) {
    console.error("PATCH /api/exams/[id] failed:", err);
    return NextResponse.json({ error: "Failed to update exam." }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const existing = await prisma.examAttempt.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Exam not found." }, { status: 404 });
    }
    await prisma.examAttempt.delete({ where: { id } });
    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    console.error("DELETE /api/exams/[id] failed:", err);
    return NextResponse.json({ error: "Failed to delete exam." }, { status: 500 });
  }
}
