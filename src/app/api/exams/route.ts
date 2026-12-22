import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { allocateQuestionsByTopic, type Difficulty } from "@/lib/adaptive";
import { generateExamQuestions, type ExamGenerationContext } from "@/lib/ai";
import type { IndexedPage } from "@/lib/chunker";

const CreateExamSchema = z.object({
  title: z.string().trim().max(140).optional(),
  documentIds: z.array(z.string().min(1)).min(1, "Select at least one document."),
  mode: z.enum(["timed", "adaptive"]).default("timed"),
  questionCount: z.union([z.literal(5), z.literal(10), z.literal(20)]).default(5),
  durationMinutes: z.number().int().min(1).max(180).default(10),
  focusTopicId: z.string().nullable().optional(),
  strictFocus: z.boolean().optional(),
});

export async function GET() {
  try {
    const attempts = await prisma.examAttempt.findMany({
      orderBy: { startedAt: "desc" },
      include: {
        _count: { select: { questions: true } },
      },
    });

    const docs = await prisma.document.findMany({
      select: { id: true, title: true },
    });
    const docTitleMap = new Map(docs.map((d) => [d.id, d.title]));

    const payload = attempts.map((a) => {
      const docIds = JSON.parse(a.documentIdsJson || "[]") as string[];
      return {
        id: a.id,
        title: a.title,
        mode: a.mode,
        documentIds: docIds,
        documentTitles: docIds
          .map((id) => docTitleMap.get(id))
          .filter((t): t is string => Boolean(t)),
        focusTopicId: a.focusTopicId,
        questionCount: a.questionCount,
        durationSeconds: a.durationSeconds,
        remainingSeconds: a.remainingSeconds,
        status: a.status,
        scorePercent: a.scorePercent,
        correctCount: a.correctCount,
        currentDifficulty: a.currentDifficulty,
        startedAt: a.startedAt,
        completedAt: a.completedAt,
      };
    });

    return NextResponse.json({ exams: payload });
  } catch (err) {
    console.error("GET /api/exams failed:", err);
    return NextResponse.json({ error: "Failed to load exams." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const validated = CreateExamSchema.safeParse(body);
    if (!validated.success) {
      return NextResponse.json(
        { error: validated.error.issues[0]?.message ?? "Invalid exam configuration." },
        { status: 400 }
      );
    }

    const { documentIds, mode, questionCount, durationMinutes, focusTopicId, strictFocus } =
      validated.data;

    const docs = await prisma.document.findMany({
      where: { id: { in: documentIds } },
      include: {
        pages: { orderBy: { pageNumber: "asc" } },
        topics: { orderBy: { masteryScore: "asc" } },
      },
    });

    if (docs.length === 0) {
      return NextResponse.json(
        { error: "Selected document(s) could not be found." },
        { status: 404 }
      );
    }

    const allDocsPages = new Map<string, IndexedPage[]>();
    const allTopics: Array<{
      id: string;
      name: string;
      masteryScore: number;
      documentId: string;
      documentTitle: string;
      sourcePages: number[];
      pages: IndexedPage[];
    }> = [];

    for (const d of docs) {
      allDocsPages.set(d.id, d.pages);
      if (d.topics.length > 0) {
        for (const t of d.topics) {
          allTopics.push({
            id: t.id,
            name: t.name,
            masteryScore: t.masteryScore,
            documentId: d.id,
            documentTitle: d.title,
            sourcePages: JSON.parse(t.sourcePagesJson || "[]") as number[],
            pages: d.pages,
          });
        }
      } else {
        allTopics.push({
          id: `doc-fallback-${d.id}`,
          name: d.title,
          masteryScore: 50,
          documentId: d.id,
          documentTitle: d.title,
          sourcePages: d.pages.map((p) => p.pageNumber),
          pages: d.pages,
        });
      }
    }

    const allocation =
      mode === "adaptive" || focusTopicId
        ? allocateQuestionsByTopic(
            allTopics.map((t) => ({
              id: t.id,
              name: t.name,
              masteryScore: t.masteryScore,
            })),
            questionCount,
            focusTopicId,
            Boolean(strictFocus && focusTopicId)
          )
        : allocateQuestionsByTopic(
            allTopics.map((t) => ({
              id: t.id,
              name: t.name,
              masteryScore: 50, // even spread in standard timed mock exam
            })),
            questionCount
          );

    const contexts: ExamGenerationContext[] = [];
    for (const alloc of allocation) {
      const topic = allTopics.find((t) => t.id === alloc.topicId);
      if (!topic) continue;
      const startDifficulty: Difficulty =
        topic.masteryScore < 45 ? "easy" : topic.masteryScore < 75 ? "medium" : "hard";
      contexts.push({
        documentId: topic.documentId,
        documentTitle: topic.documentTitle,
        pages: topic.pages,
        topicId: topic.id.startsWith("doc-fallback-") ? null : topic.id,
        topicName: topic.name,
        sourcePages: topic.sourcePages,
        count: alloc.count,
        startDifficulty,
      });
    }

    const generated = await generateExamQuestions(contexts, allDocsPages);
    if (generated.length === 0) {
      return NextResponse.json(
        { error: "Unable to generate questions from the selected documents." },
        { status: 400 }
      );
    }

    const focusedTopicName = focusTopicId
      ? allTopics.find((t) => t.id === focusTopicId)?.name
      : undefined;

    const defaultTitle = focusedTopicName
      ? `Targeted Drill: ${focusedTopicName}`
      : mode === "adaptive"
      ? `Adaptive Practice (${docs.length === 1 ? docs[0].title.slice(0, 28) : `${docs.length} docs`})`
      : `Timed Mock Exam (${docs.length === 1 ? docs[0].title.slice(0, 28) : `${docs.length} docs`})`;

    const durationSeconds = durationMinutes * 60;

    const attempt = await prisma.examAttempt.create({
      data: {
        title: validated.data.title?.trim() || defaultTitle,
        mode,
        documentIdsJson: JSON.stringify(docs.map((d) => d.id)),
        focusTopicId: focusTopicId ?? null,
        questionCount: generated.length,
        durationSeconds,
        remainingSeconds: durationSeconds,
        status: "in_progress",
        currentDifficulty: "medium",
        questions: {
          create: generated.map((q, idx) => ({
            documentId: q.documentId,
            topicId: q.topicId,
            orderIndex: idx,
            type: q.type,
            difficulty: q.difficulty,
            prompt: q.prompt,
            optionsJson: q.options ? JSON.stringify(q.options) : null,
            correctAnswer: q.correctAnswer,
            rubric: q.rubric,
            explanation: q.explanation,
            pageNumber: q.pageNumber,
          })),
        },
      },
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

    return NextResponse.json(
      {
        exam: {
          id: attempt.id,
          title: attempt.title,
          mode: attempt.mode,
          documentIds: docs.map((d) => d.id),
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
          questions: attempt.questions.map((q) => ({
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
            aiFeedback: q.aiFeedback,
          })),
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("POST /api/exams failed:", err);
    return NextResponse.json(
      { error: "Failed to create exam session." },
      { status: 500 }
    );
  }
}
