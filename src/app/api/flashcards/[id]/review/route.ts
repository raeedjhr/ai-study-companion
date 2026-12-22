import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { calculateSM2 } from "@/lib/sm2";
import { recalculateTopicMastery } from "@/lib/mastery";

const ReviewSchema = z.object({
  rating: z.enum(["again", "hard", "good", "easy"]),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const validated = ReviewSchema.safeParse(body);
    if (!validated.success) {
      return NextResponse.json(
        { error: "Rating must be one of: again, hard, good, easy." },
        { status: 400 }
      );
    }

    const card = await prisma.flashcard.findUnique({ where: { id } });
    if (!card) {
      return NextResponse.json({ error: "Flashcard not found." }, { status: 404 });
    }

    const now = new Date();
    const sm2 = calculateSM2(
      {
        repetitions: card.repetitions,
        interval: card.interval,
        easeFactor: card.easeFactor,
      },
      validated.data.rating,
      now
    );

    const passed = sm2.quality >= 3;

    const updated = await prisma.flashcard.update({
      where: { id },
      data: {
        repetitions: sm2.repetitions,
        interval: sm2.interval,
        easeFactor: sm2.easeFactor,
        nextReviewDate: sm2.nextReviewDate,
        lastReviewedAt: now,
        totalReviews: card.totalReviews + 1,
        correctReviews: card.correctReviews + (passed ? 1 : 0),
      },
      include: {
        topic: { select: { id: true, name: true } },
        document: { select: { id: true, title: true, pageCount: true } },
      },
    });

    if (card.topicId) {
      await recalculateTopicMastery(card.topicId);
    }

    return NextResponse.json({
      flashcard: {
        ...updated,
        isDue: updated.nextReviewDate.getTime() <= now.getTime(),
      },
      sm2,
    });
  } catch (err) {
    console.error("POST /api/flashcards/[id]/review failed:", err);
    return NextResponse.json(
      { error: "Failed to record flashcard review." },
      { status: 500 }
    );
  }
}
