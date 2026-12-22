import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { generateFlashcards } from "@/lib/ai";

const CreateCardSchema = z.object({
  documentId: z.string().min(1),
  topicId: z.string().nullable().optional(),
  front: z.string().trim().min(2, "Question front is required.").max(600),
  back: z.string().trim().min(2, "Answer back is required.").max(1200),
  pageNumber: z.number().int().min(1).default(1),
});

const GenerateCardsSchema = z.object({
  action: z.literal("generate"),
  documentId: z.string().min(1),
  count: z.number().int().min(1).max(20).default(6),
});

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const documentId = searchParams.get("documentId") || undefined;
    const topicId = searchParams.get("topicId") || undefined;
    const dueOnly = searchParams.get("dueOnly") === "true";

    const where: Record<string, unknown> = {};
    if (documentId) where.documentId = documentId;
    if (topicId) where.topicId = topicId;
    if (dueOnly) where.nextReviewDate = { lte: new Date() };

    const flashcards = await prisma.flashcard.findMany({
      where,
      orderBy: [{ nextReviewDate: "asc" }, { createdAt: "desc" }],
      include: {
        topic: { select: { id: true, name: true } },
        document: { select: { id: true, title: true, pageCount: true } },
      },
    });

    const now = new Date();
    const enriched = flashcards.map((fc) => ({
      ...fc,
      isDue: fc.nextReviewDate.getTime() <= now.getTime(),
    }));

    return NextResponse.json({ flashcards: enriched });
  } catch (err) {
    console.error("GET /api/flashcards failed:", err);
    return NextResponse.json(
      { error: "Failed to load flashcards." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    if (body?.action === "generate") {
      const validated = GenerateCardsSchema.safeParse(body);
      if (!validated.success) {
        return NextResponse.json(
          { error: validated.error.issues[0]?.message ?? "Invalid request." },
          { status: 400 }
        );
      }

      const doc = await prisma.document.findUnique({
        where: { id: validated.data.documentId },
        include: {
          pages: { orderBy: { pageNumber: "asc" } },
          topics: true,
        },
      });
      if (!doc) {
        return NextResponse.json({ error: "Document not found." }, { status: 404 });
      }

      const generated = await generateFlashcards(
        doc.title,
        doc.pages,
        doc.topics.map((t) => ({
          name: t.name,
          sourcePages: JSON.parse(t.sourcePagesJson || "[]") as number[],
        })),
        validated.data.count
      );

      const topicIdByName = new Map(
        doc.topics.map((t) => [t.name.toLowerCase(), t.id])
      );
      const fallbackTopicId = doc.topics[0]?.id ?? null;

      const createdCards = await prisma.$transaction(
        generated.map((fc) =>
          prisma.flashcard.create({
            data: {
              documentId: doc.id,
              topicId: topicIdByName.get(fc.topicName.toLowerCase()) ?? fallbackTopicId,
              front: fc.front,
              back: fc.back,
              pageNumber: Math.min(doc.pageCount, Math.max(1, fc.pageNumber)),
            },
            include: {
              topic: { select: { id: true, name: true } },
              document: { select: { id: true, title: true, pageCount: true } },
            },
          })
        )
      );

      return NextResponse.json(
        {
          flashcards: createdCards.map((c) => ({ ...c, isDue: true })),
          generatedCount: createdCards.length,
        },
        { status: 201 }
      );
    }

    const validated = CreateCardSchema.safeParse(body);
    if (!validated.success) {
      return NextResponse.json(
        { error: validated.error.issues[0]?.message ?? "Invalid flashcard data." },
        { status: 400 }
      );
    }

    const doc = await prisma.document.findUnique({
      where: { id: validated.data.documentId },
    });
    if (!doc) {
      return NextResponse.json({ error: "Document not found." }, { status: 404 });
    }

    const created = await prisma.flashcard.create({
      data: {
        documentId: validated.data.documentId,
        topicId: validated.data.topicId ?? null,
        front: validated.data.front,
        back: validated.data.back,
        pageNumber: Math.min(doc.pageCount, Math.max(1, validated.data.pageNumber)),
      },
      include: {
        topic: { select: { id: true, name: true } },
        document: { select: { id: true, title: true, pageCount: true } },
      },
    });

    return NextResponse.json(
      { flashcard: { ...created, isDue: true } },
      { status: 201 }
    );
  } catch (err) {
    console.error("POST /api/flashcards failed:", err);
    return NextResponse.json(
      { error: "Failed to create flashcard." },
      { status: 500 }
    );
  }
}
