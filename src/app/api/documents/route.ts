import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { parseDocumentInput } from "@/lib/parser";
import {
  extractTopics,
  generateCornellNotes,
  generateFlashcards,
  generateStudyTricks,
} from "@/lib/ai";
import type { SourceKind } from "@/lib/slideStudyEngine";
import { isCardDue } from "@/lib/sm2";

const CreateTextDocSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(160),
  rawText: z.string().trim().min(20, "Please paste at least 20 characters of lecture notes."),
});

export async function GET() {
  try {
    const docs = await prisma.document.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        _count: {
          select: {
            topics: true,
            flashcards: true,
            chatMessages: true,
          },
        },
        cornellNote: {
          select: { id: true },
        },
        flashcards: {
          select: { nextReviewDate: true },
        },
        topics: {
          select: { id: true, name: true, masteryScore: true },
        },
      },
    });

    const now = new Date();
    const payload = docs.map((d) => {
      const dueFlashcardCount = d.flashcards.filter((f) =>
        isCardDue(f.nextReviewDate, now)
      ).length;
      return {
        id: d.id,
        title: d.title,
        fileName: d.fileName,
        sourceType: d.sourceType,
        pageCount: d.pageCount,
        wordCount: d.wordCount,
        topicCount: d._count.topics,
        flashcardCount: d._count.flashcards,
        dueFlashcardCount,
        hasCornellNote: Boolean(d.cornellNote),
        topics: d.topics,
        createdAt: d.createdAt,
        updatedAt: d.updatedAt,
      };
    });

    return NextResponse.json({ documents: payload });
  } catch (err) {
    console.error("GET /api/documents failed:", err);
    return NextResponse.json(
      { error: "Failed to load documents." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get("content-type") ?? "";
    let parsedDoc;

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file");
      const titleField = formData.get("title");
      const rawTextField = formData.get("rawText");

      if (file instanceof File && file.size > 0) {
        if (file.size > 20 * 1024 * 1024) {
          return NextResponse.json(
            { error: "File exceeds the 20 MB upload limit." },
            { status: 400 }
          );
        }
        const arrayBuffer = await file.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        parsedDoc = await parseDocumentInput({
          title: typeof titleField === "string" ? titleField : undefined,
          fileName: file.name,
          buffer,
        });
      } else if (typeof rawTextField === "string" && rawTextField.trim()) {
        const validated = CreateTextDocSchema.safeParse({
          title:
            typeof titleField === "string" && titleField.trim()
              ? titleField
              : "Pasted Lecture Notes",
          rawText: rawTextField,
        });
        if (!validated.success) {
          return NextResponse.json(
            { error: validated.error.issues[0]?.message ?? "Invalid text input." },
            { status: 400 }
          );
        }
        parsedDoc = await parseDocumentInput({
          title: validated.data.title,
          rawText: validated.data.rawText,
        });
      } else {
        return NextResponse.json(
          { error: "Please attach a .pdf, .pptx, .txt, or .md file or paste lecture notes." },
          { status: 400 }
        );
      }
    } else {
      const body = await req.json();
      const validated = CreateTextDocSchema.safeParse(body);
      if (!validated.success) {
        return NextResponse.json(
          { error: validated.error.issues[0]?.message ?? "Invalid request body." },
          { status: 400 }
        );
      }
      parsedDoc = await parseDocumentInput({
        title: validated.data.title,
        rawText: validated.data.rawText,
      });
    }

    const sourceKind = parsedDoc.sourceType as SourceKind;
    // Generate topics, 100% slide-grounded Cornell notes, Study Tricks, and starter flashcards
    const [topics, cornell, tricks] = await Promise.all([
      extractTopics(parsedDoc.title, parsedDoc.pages, sourceKind),
      generateCornellNotes(parsedDoc.title, parsedDoc.pages, sourceKind),
      generateStudyTricks(parsedDoc.title, parsedDoc.pages, sourceKind),
    ]);

    const starterCards = await generateFlashcards(
      parsedDoc.title,
      parsedDoc.pages,
      topics,
      Math.min(12, Math.max(6, topics.length * 2)),
      sourceKind
    );

    const created = await prisma.$transaction(async (tx) => {
      const doc = await tx.document.create({
        data: {
          title: parsedDoc.title,
          fileName: parsedDoc.fileName,
          sourceType: parsedDoc.sourceType,
          pageCount: parsedDoc.pageCount,
          wordCount: parsedDoc.wordCount,
          pages: {
            create: parsedDoc.pages.map((p) => ({
              pageNumber: p.pageNumber,
              content: p.content,
              wordCount: p.wordCount,
            })),
          },
          cornellNote: {
            create: {
              cuesJson: JSON.stringify(cornell.cues),
              notesJson: JSON.stringify(cornell.notes),
              summary: cornell.summary,
            },
          },
          studyTrick: {
            create: {
              acronymsJson: JSON.stringify(tricks.acronyms),
              studyPlanJson: JSON.stringify(tricks.studyPlan),
              memoryHooksJson: JSON.stringify(tricks.memoryHooks),
            },
          },
        },
      });

      const createdTopics = [];
      const topicIdByName = new Map<string, string>();
      for (const t of topics) {
        const createdTopic = await tx.topic.create({
          data: {
            documentId: doc.id,
            name: t.name,
            description: t.description,
            sourcePagesJson: JSON.stringify(t.sourcePages),
            masteryScore: 0,
          },
        });
        createdTopics.push({
          id: createdTopic.id,
          name: createdTopic.name,
          masteryScore: createdTopic.masteryScore,
        });
        topicIdByName.set(t.name.toLowerCase(), createdTopic.id);
      }

      const fallbackTopicId = topicIdByName.values().next().value ?? null;

      if (starterCards.length > 0) {
        await tx.flashcard.createMany({
          data: starterCards.map((fc) => ({
            documentId: doc.id,
            topicId: topicIdByName.get(fc.topicName.toLowerCase()) ?? fallbackTopicId,
            front: fc.front,
            back: fc.back,
            pageNumber: fc.pageNumber,
          })),
        });
      }

      return { doc, createdTopics };
    });

    return NextResponse.json(
      {
        document: {
          id: created.doc.id,
          title: created.doc.title,
          fileName: created.doc.fileName,
          sourceType: created.doc.sourceType,
          pageCount: created.doc.pageCount,
          wordCount: created.doc.wordCount,
          topicCount: created.createdTopics.length,
          flashcardCount: starterCards.length,
          dueFlashcardCount: starterCards.length,
          hasCornellNote: true,
          topics: created.createdTopics,
          createdAt: created.doc.createdAt,
          updatedAt: created.doc.updatedAt,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("POST /api/documents failed:", err);
    const message =
      err instanceof Error ? err.message : "Failed to ingest document.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
