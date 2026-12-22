import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { generateCornellNotes } from "@/lib/ai";
import type { SourceKind } from "@/lib/slideStudyEngine";

const UpdateCornellSchema = z.object({
  cues: z.array(
    z.object({
      question: z.string().trim().min(1),
      tag: z.string().trim().min(1).max(40),
      pageNumber: z.number().int().min(1),
    })
  ),
  notes: z.array(
    z.object({
      heading: z.string().trim().min(1),
      pageNumber: z.number().int().min(1).optional(),
      bullets: z.array(z.string().trim().min(1)),
      extraExplanation: z.string().optional(),
    })
  ),
  summary: z.string().trim().min(1),
});

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const doc = await prisma.document.findUnique({
      where: { id },
      include: { cornellNote: true },
    });

    if (!doc) {
      return NextResponse.json({ error: "Document not found." }, { status: 404 });
    }

    if (!doc.cornellNote) {
      return NextResponse.json({ cornellNote: null });
    }

    return NextResponse.json({
      cornellNote: {
        id: doc.cornellNote.id,
        documentId: doc.id,
        cues: JSON.parse(doc.cornellNote.cuesJson || "[]"),
        notes: JSON.parse(doc.cornellNote.notesJson || "[]"),
        summary: doc.cornellNote.summary,
        updatedAt: doc.cornellNote.updatedAt,
      },
    });
  } catch (err) {
    console.error("GET /api/documents/[id]/cornell failed:", err);
    return NextResponse.json(
      { error: "Failed to load Cornell notes." },
      { status: 500 }
    );
  }
}

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const doc = await prisma.document.findUnique({
      where: { id },
      include: { pages: { orderBy: { pageNumber: "asc" } } },
    });

    if (!doc) {
      return NextResponse.json({ error: "Document not found." }, { status: 404 });
    }

    const generated = await generateCornellNotes(
      doc.title,
      doc.pages,
      (doc.sourceType as SourceKind) || "pdf"
    );

    const saved = await prisma.cornellNote.upsert({
      where: { documentId: doc.id },
      create: {
        documentId: doc.id,
        cuesJson: JSON.stringify(generated.cues),
        notesJson: JSON.stringify(generated.notes),
        summary: generated.summary,
      },
      update: {
        cuesJson: JSON.stringify(generated.cues),
        notesJson: JSON.stringify(generated.notes),
        summary: generated.summary,
      },
    });

    return NextResponse.json({
      cornellNote: {
        id: saved.id,
        documentId: saved.documentId,
        cues: generated.cues,
        notes: generated.notes,
        summary: generated.summary,
        updatedAt: saved.updatedAt,
      },
    });
  } catch (err) {
    console.error("POST /api/documents/[id]/cornell failed:", err);
    return NextResponse.json(
      { error: "Failed to generate Cornell notes." },
      { status: 500 }
    );
  }
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const validated = UpdateCornellSchema.safeParse(body);
    if (!validated.success) {
      return NextResponse.json(
        { error: validated.error.issues[0]?.message ?? "Invalid Cornell notes data." },
        { status: 400 }
      );
    }

    const doc = await prisma.document.findUnique({ where: { id } });
    if (!doc) {
      return NextResponse.json({ error: "Document not found." }, { status: 404 });
    }

    const saved = await prisma.cornellNote.upsert({
      where: { documentId: doc.id },
      create: {
        documentId: doc.id,
        cuesJson: JSON.stringify(validated.data.cues),
        notesJson: JSON.stringify(validated.data.notes),
        summary: validated.data.summary,
      },
      update: {
        cuesJson: JSON.stringify(validated.data.cues),
        notesJson: JSON.stringify(validated.data.notes),
        summary: validated.data.summary,
      },
    });

    return NextResponse.json({
      cornellNote: {
        id: saved.id,
        documentId: saved.documentId,
        cues: validated.data.cues,
        notes: validated.data.notes,
        summary: validated.data.summary,
        updatedAt: saved.updatedAt,
      },
    });
  } catch (err) {
    console.error("PUT /api/documents/[id]/cornell failed:", err);
    return NextResponse.json(
      { error: "Failed to save Cornell notes." },
      { status: 500 }
    );
  }
}
