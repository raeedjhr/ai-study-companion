import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { allocateQuestionsByTopic, type Difficulty } from "@/lib/adaptive";
import {
  generateExamQuestions,
  getProviderStatus,
  type ExamGenerationContext,
  type GeneratedExamQuestion,
} from "@/lib/ai";
import { selectCuratedQuestions } from "@/lib/questionBank";
import { getCuratedBankForDocument } from "@/lib/questionBankServer";
import { selectSlidesForExam, type SourceKind } from "@/lib/slideStudyEngine";
import type { IndexedPage } from "@/lib/chunker";

const CreateExamSchema = z.object({
  title: z.string().trim().max(140).optional(),
  documentIds: z.array(z.string().min(1)).min(1, "Select at least one document."),
  mode: z.enum(["timed", "adaptive"]).default("timed"),
  scopeMode: z.enum(["all_slides", "slide_range", "topic_focus"]).default("all_slides"),
  slideStart: z.number().int().min(1).nullable().optional(),
  slideEnd: z.number().int().min(1).nullable().optional(),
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
        scopeMode: a.scopeMode,
        slideStart: a.slideStart,
        slideEnd: a.slideEnd,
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

    const {
      documentIds,
      mode,
      scopeMode,
      slideStart,
      slideEnd,
      questionCount,
      durationMinutes,
      focusTopicId,
      strictFocus,
    } = validated.data;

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
      sourceType: SourceKind;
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
            sourceType: (d.sourceType as SourceKind) || "pdf",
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
          sourceType: (d.sourceType as SourceKind) || "pdf",
          sourcePages: d.pages.map((p) => p.pageNumber),
          pages: d.pages,
        });
      }
    }

    const contexts: ExamGenerationContext[] = [];
    const generated: GeneratedExamQuestion[] = [];
    const effectiveScope = focusTopicId && strictFocus ? "topic_focus" : scopeMode;
    const useCuratedDemo = getProviderStatus().demoMode;
    const usedPrompts = new Set<string>();
    const runSeed = Date.now() + Math.floor(Math.random() * 100000);

    if (effectiveScope === "all_slides" || effectiveScope === "slide_range") {
      // Distribute questions across the exact selected slide pool
      const perDocBase = Math.floor(questionCount / docs.length);
      let remainder = questionCount - perDocBase * docs.length;

      for (let dIdx = 0; dIdx < docs.length; dIdx++) {
        const d = docs[dIdx];
        const qForDoc = perDocBase + (remainder > 0 ? 1 : 0);
        if (remainder > 0) remainder -= 1;
        if (qForDoc <= 0) continue;

        let remainingForDoc = qForDoc;
        const sourceType = (d.sourceType as SourceKind) || "pdf";

        if (useCuratedDemo) {
          const curatedBank = await getCuratedBankForDocument(d.id, d.title);
          const picked = selectCuratedQuestions({
            bankForDoc: curatedBank,
            count: qForDoc,
            scopeMode: effectiveScope,
            slideStart,
            slideEnd,
            sourceType,
            seed: runSeed + dIdx * 101,
            excludePrompts: usedPrompts,
          });
          for (const q of picked) {
            const matchingTopic = d.topics.find((t) => {
              const sp = JSON.parse(t.sourcePagesJson || "[]") as number[];
              return sp.includes(q.pageNumber);
            });
            usedPrompts.add(q.prompt.trim().toLowerCase());
            generated.push({
              documentId: d.id,
              topicId: matchingTopic?.id ?? d.topics[0]?.id ?? null,
              topicName: matchingTopic?.name ?? q.topicHint,
              type: q.type,
              difficulty: q.difficulty,
              prompt: q.prompt,
              options: q.options,
              correctAnswer: q.correctAnswer,
              rubric: q.rubric,
              explanation: q.explanation,
              pageNumber: q.pageNumber,
            });
          }
          remainingForDoc -= picked.length;
        }

        if (remainingForDoc <= 0) continue;

        const targetPages = selectSlidesForExam(
          d.pages,
          remainingForDoc,
          effectiveScope,
          slideStart,
          slideEnd
        );

        for (const pg of targetPages) {
          const matchingTopic = d.topics.find((t) => {
            const sp = JSON.parse(t.sourcePagesJson || "[]") as number[];
            return sp.includes(pg.pageNumber);
          });
          contexts.push({
            documentId: d.id,
            documentTitle: d.title,
            sourceType,
            pages: d.pages,
            topicId: matchingTopic?.id ?? null,
            topicName:
              matchingTopic?.name ??
              `${sourceType === "pptx" ? "Slide" : "Page"} ${pg.pageNumber}`,
            sourcePages: [pg.pageNumber],
            count: 1,
            startDifficulty:
              matchingTopic && matchingTopic.masteryScore < 45
                ? "easy"
                : matchingTopic && matchingTopic.masteryScore >= 75
                ? "hard"
                : "medium",
          });
        }
      }
    } else {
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
                masteryScore: 50,
              })),
              questionCount
            );

      for (let aIdx = 0; aIdx < allocation.length; aIdx++) {
        const alloc = allocation[aIdx];
        const topic = allTopics.find((t) => t.id === alloc.topicId);
        if (!topic) continue;
        const startDifficulty: Difficulty =
          topic.masteryScore < 45 ? "easy" : topic.masteryScore < 75 ? "medium" : "hard";

        let remainingCount = alloc.count;
        if (useCuratedDemo) {
          const curatedBank = await getCuratedBankForDocument(
            topic.documentId,
            topic.documentTitle
          );
          const picked = selectCuratedQuestions({
            bankForDoc: curatedBank,
            count: alloc.count,
            scopeMode: "topic_focus",
            allowedPages: topic.sourcePages,
            targetDifficulty: mode === "adaptive" ? startDifficulty : undefined,
            sourceType: topic.sourceType,
            seed: runSeed + aIdx * 131,
            excludePrompts: usedPrompts,
          });
          for (const q of picked) {
            usedPrompts.add(q.prompt.trim().toLowerCase());
            generated.push({
              documentId: topic.documentId,
              topicId: topic.id.startsWith("doc-fallback-") ? null : topic.id,
              topicName: topic.name,
              type: q.type,
              difficulty: q.difficulty,
              prompt: q.prompt,
              options: q.options,
              correctAnswer: q.correctAnswer,
              rubric: q.rubric,
              explanation: q.explanation,
              pageNumber: q.pageNumber,
            });
          }
          remainingCount -= picked.length;
        }

        if (remainingCount <= 0) continue;

        contexts.push({
          documentId: topic.documentId,
          documentTitle: topic.documentTitle,
          sourceType: topic.sourceType,
          pages: topic.pages,
          topicId: topic.id.startsWith("doc-fallback-") ? null : topic.id,
          topicName: topic.name,
          sourcePages: topic.sourcePages,
          count: remainingCount,
          startDifficulty,
        });
      }
    }

    if (contexts.length > 0) {
      const fallbackGenerated = await generateExamQuestions(contexts, allDocsPages);
      generated.push(...fallbackGenerated);
    }
    if (generated.length === 0) {
      return NextResponse.json(
        { error: "Unable to generate questions from the selected documents." },
        { status: 400 }
      );
    }

    const focusedTopicName = focusTopicId
      ? allTopics.find((t) => t.id === focusTopicId)?.name
      : undefined;

    const unitLabel = docs[0]?.sourceType === "pptx" ? "Slides" : "Pages";
    const defaultTitle = focusedTopicName
      ? `Targeted Drill: ${focusedTopicName}`
      : effectiveScope === "slide_range"
      ? `${unitLabel} ${slideStart ?? 1}–${slideEnd ?? docs[0]?.pageCount ?? 1} Test`
      : mode === "adaptive"
      ? `Adaptive Practice (${docs.length === 1 ? docs[0].title.slice(0, 28) : `${docs.length} docs`})`
      : `Timed Mock Exam (${docs.length === 1 ? docs[0].title.slice(0, 28) : `${docs.length} docs`})`;

    const durationSeconds = durationMinutes * 60;

    const attempt = await prisma.examAttempt.create({
      data: {
        title: validated.data.title?.trim() || defaultTitle,
        mode,
        scopeMode: effectiveScope,
        slideStart: effectiveScope === "slide_range" ? slideStart ?? 1 : null,
        slideEnd: effectiveScope === "slide_range" ? slideEnd ?? docs[0]?.pageCount ?? 1 : null,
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
          scopeMode: attempt.scopeMode,
          slideStart: attempt.slideStart,
          slideEnd: attempt.slideEnd,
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
