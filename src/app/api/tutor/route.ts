import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { answerTutorQuestion, getProviderStatus } from "@/lib/ai";

const AskTutorSchema = z.object({
  documentId: z.string().min(1),
  message: z.string().trim().min(2, "Please enter a question.").max(1200),
});

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const documentId = searchParams.get("documentId");
    if (!documentId) {
      return NextResponse.json(
        { error: "documentId query parameter is required." },
        { status: 400 }
      );
    }

    const messages = await prisma.chatMessage.findMany({
      where: { documentId },
      orderBy: { createdAt: "asc" },
    });

    return NextResponse.json({
      messages: messages.map((m) => ({
        id: m.id,
        documentId: m.documentId,
        role: m.role,
        content: m.content,
        citedPages: JSON.parse(m.citedPagesJson || "[]") as number[],
        createdAt: m.createdAt,
      })),
      provider: getProviderStatus(),
    });
  } catch (err) {
    console.error("GET /api/tutor failed:", err);
    return NextResponse.json(
      { error: "Failed to load chat history." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const validated = AskTutorSchema.safeParse(body);
    if (!validated.success) {
      return NextResponse.json(
        { error: validated.error.issues[0]?.message ?? "Invalid message." },
        { status: 400 }
      );
    }

    const doc = await prisma.document.findUnique({
      where: { id: validated.data.documentId },
      include: {
        pages: { orderBy: { pageNumber: "asc" } },
        chatMessages: { orderBy: { createdAt: "asc" }, take: 12 },
      },
    });

    if (!doc) {
      return NextResponse.json({ error: "Document not found." }, { status: 404 });
    }

    const userMsg = await prisma.chatMessage.create({
      data: {
        documentId: doc.id,
        role: "user",
        content: validated.data.message,
        citedPagesJson: "[]",
      },
    });

    const tutorReply = await answerTutorQuestion({
      documentTitle: doc.title,
      sourceType: (doc.sourceType as "pdf" | "pptx" | "text") || "pdf",
      pages: doc.pages,
      question: validated.data.message,
      history: doc.chatMessages.map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: m.content,
      })),
    });

    const assistantMsg = await prisma.chatMessage.create({
      data: {
        documentId: doc.id,
        role: "assistant",
        content: tutorReply.answer,
        citedPagesJson: JSON.stringify(tutorReply.citedPages),
      },
    });

    const pageExcerptMap = doc.pages
      .filter((p) => tutorReply.citedPages.includes(p.pageNumber))
      .map((p) => ({
        pageNumber: p.pageNumber,
        excerpt: p.content.slice(0, 260).trim(),
      }));

    return NextResponse.json({
      userMessage: {
        id: userMsg.id,
        documentId: userMsg.documentId,
        role: userMsg.role,
        content: userMsg.content,
        citedPages: [],
        createdAt: userMsg.createdAt,
      },
      assistantMessage: {
        id: assistantMsg.id,
        documentId: assistantMsg.documentId,
        role: assistantMsg.role,
        content: assistantMsg.content,
        citedPages: tutorReply.citedPages,
        covered: tutorReply.covered,
        createdAt: assistantMsg.createdAt,
      },
      sources: pageExcerptMap,
      provider: tutorReply.provider,
    });
  } catch (err) {
    console.error("POST /api/tutor failed:", err);
    return NextResponse.json(
      { error: "Failed to generate tutor response." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const documentId = searchParams.get("documentId");
    if (!documentId) {
      return NextResponse.json(
        { error: "documentId query parameter is required." },
        { status: 400 }
      );
    }

    await prisma.chatMessage.deleteMany({ where: { documentId } });
    return NextResponse.json({ cleared: true });
  } catch (err) {
    console.error("DELETE /api/tutor failed:", err);
    return NextResponse.json(
      { error: "Failed to clear chat history." },
      { status: 500 }
    );
  }
}
