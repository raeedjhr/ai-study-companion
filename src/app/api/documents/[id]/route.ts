import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";

const RenameSchema = z.object({
  title: z.string().trim().min(1, "Title cannot be empty.").max(160),
});

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const doc = await prisma.document.findUnique({
      where: { id },
      include: {
        pages: { orderBy: { pageNumber: "asc" } },
        topics: { orderBy: { masteryScore: "asc" } },
        cornellNote: true,
        _count: {
          select: { flashcards: true, chatMessages: true },
        },
      },
    });

    if (!doc) {
      return NextResponse.json({ error: "Document not found." }, { status: 404 });
    }

    return NextResponse.json({
      document: {
        id: doc.id,
        title: doc.title,
        fileName: doc.fileName,
        sourceType: doc.sourceType,
        pageCount: doc.pageCount,
        wordCount: doc.wordCount,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
        pages: doc.pages,
        topics: doc.topics.map((t) => ({
          id: t.id,
          name: t.name,
          description: t.description,
          masteryScore: t.masteryScore,
          sourcePages: JSON.parse(t.sourcePagesJson || "[]") as number[],
        })),
        hasCornellNote: Boolean(doc.cornellNote),
        flashcardCount: doc._count.flashcards,
        chatCount: doc._count.chatMessages,
      },
    });
  } catch (err) {
    console.error("GET /api/documents/[id] failed:", err);
    return NextResponse.json(
      { error: "Failed to load document." },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const validated = RenameSchema.safeParse(body);
    if (!validated.success) {
      return NextResponse.json(
        { error: validated.error.issues[0]?.message ?? "Invalid title." },
        { status: 400 }
      );
    }

    const existing = await prisma.document.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Document not found." }, { status: 404 });
    }

    const updated = await prisma.document.update({
      where: { id },
      data: { title: validated.data.title },
    });

    return NextResponse.json({ document: updated });
  } catch (err) {
    console.error("PATCH /api/documents/[id] failed:", err);
    return NextResponse.json(
      { error: "Failed to rename document." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const existing = await prisma.document.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Document not found." }, { status: 404 });
    }

    await prisma.document.delete({ where: { id } });
    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    console.error("DELETE /api/documents/[id] failed:", err);
    return NextResponse.json(
      { error: "Failed to delete document." },
      { status: 500 }
    );
  }
}
