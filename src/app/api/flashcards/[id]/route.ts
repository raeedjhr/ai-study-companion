import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";

const UpdateCardSchema = z.object({
  front: z.string().trim().min(2).max(600).optional(),
  back: z.string().trim().min(2).max(1200).optional(),
  topicId: z.string().nullable().optional(),
  pageNumber: z.number().int().min(1).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const validated = UpdateCardSchema.safeParse(body);
    if (!validated.success) {
      return NextResponse.json(
        { error: validated.error.issues[0]?.message ?? "Invalid flashcard update." },
        { status: 400 }
      );
    }

    const existing = await prisma.flashcard.findUnique({
      where: { id },
      include: { document: { select: { pageCount: true } } },
    });
    if (!existing) {
      return NextResponse.json({ error: "Flashcard not found." }, { status: 404 });
    }

    const updated = await prisma.flashcard.update({
      where: { id },
      data: {
        ...(validated.data.front !== undefined ? { front: validated.data.front } : {}),
        ...(validated.data.back !== undefined ? { back: validated.data.back } : {}),
        ...(validated.data.topicId !== undefined ? { topicId: validated.data.topicId } : {}),
        ...(validated.data.pageNumber !== undefined
          ? {
              pageNumber: Math.min(
                existing.document.pageCount,
                Math.max(1, validated.data.pageNumber)
              ),
            }
          : {}),
      },
      include: {
        topic: { select: { id: true, name: true } },
        document: { select: { id: true, title: true, pageCount: true } },
      },
    });

    return NextResponse.json({
      flashcard: {
        ...updated,
        isDue: updated.nextReviewDate.getTime() <= Date.now(),
      },
    });
  } catch (err) {
    console.error("PATCH /api/flashcards/[id] failed:", err);
    return NextResponse.json(
      { error: "Failed to update flashcard." },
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
    const existing = await prisma.flashcard.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Flashcard not found." }, { status: 404 });
    }

    await prisma.flashcard.delete({ where: { id } });
    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    console.error("DELETE /api/flashcards/[id] failed:", err);
    return NextResponse.json(
      { error: "Failed to delete flashcard." },
      { status: 500 }
    );
  }
}
