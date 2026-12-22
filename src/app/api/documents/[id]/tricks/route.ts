import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { generateStudyTricks } from "@/lib/ai";
import type { SourceKind } from "@/lib/slideStudyEngine";

const UpdateTricksSchema = z.object({
  acronyms: z.array(
    z.object({
      acronym: z.string().trim().min(1),
      title: z.string().trim().min(1),
      mnemonicPhrase: z.string().trim().min(1),
      entries: z.array(
        z.object({
          letter: z.string().trim().min(1),
          term: z.string().trim().min(1),
          pageNumber: z.number().int().min(1),
        })
      ),
      sourcePages: z.array(z.number().int().min(1)),
    })
  ),
  studyPlan: z.object({
    recommendedOrder: z.array(
      z.object({
        phase: z.string().trim().min(1),
        rangeLabel: z.string().trim().min(1),
        pageNumbers: z.array(z.number().int().min(1)),
        goal: z.string().trim().min(1),
      })
    ),
    activeRecallSteps: z.array(z.string().trim().min(1)),
    spacedRepetitionTip: z.string().trim().min(1),
    examTraps: z.array(
      z.object({
        label: z.string().trim().min(1),
        detail: z.string().trim().min(1),
        pageNumber: z.number().int().min(1),
      })
    ),
  }),
  memoryHooks: z.array(
    z.object({
      concept: z.string().trim().min(1),
      slideDefinition: z.string().trim().min(1),
      memoryAid: z.string().trim().min(1),
      pageNumber: z.number().int().min(1),
    })
  ),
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
        studyTrick: true,
        pages: { orderBy: { pageNumber: "asc" } },
      },
    });

    if (!doc) {
      return NextResponse.json({ error: "Document not found." }, { status: 404 });
    }

    if (doc.studyTrick) {
      return NextResponse.json({
        studyTricks: {
          id: doc.studyTrick.id,
          documentId: doc.id,
          acronyms: JSON.parse(doc.studyTrick.acronymsJson || "[]"),
          studyPlan: JSON.parse(doc.studyTrick.studyPlanJson || "{}"),
          memoryHooks: JSON.parse(doc.studyTrick.memoryHooksJson || "[]"),
          updatedAt: doc.studyTrick.updatedAt,
        },
      });
    }

    // Lazily generate & persist for pre-existing documents created before StudyTricks existed
    const generated = await generateStudyTricks(
      doc.title,
      doc.pages,
      (doc.sourceType as SourceKind) || "pdf"
    );
    const saved = await prisma.studyTrick.create({
      data: {
        documentId: doc.id,
        acronymsJson: JSON.stringify(generated.acronyms),
        studyPlanJson: JSON.stringify(generated.studyPlan),
        memoryHooksJson: JSON.stringify(generated.memoryHooks),
      },
    });

    return NextResponse.json({
      studyTricks: {
        id: saved.id,
        documentId: doc.id,
        acronyms: generated.acronyms,
        studyPlan: generated.studyPlan,
        memoryHooks: generated.memoryHooks,
        updatedAt: saved.updatedAt,
      },
    });
  } catch (err) {
    console.error("GET /api/documents/[id]/tricks failed:", err);
    return NextResponse.json(
      { error: "Failed to load study tricks." },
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

    const generated = await generateStudyTricks(
      doc.title,
      doc.pages,
      (doc.sourceType as SourceKind) || "pdf"
    );

    const saved = await prisma.studyTrick.upsert({
      where: { documentId: doc.id },
      create: {
        documentId: doc.id,
        acronymsJson: JSON.stringify(generated.acronyms),
        studyPlanJson: JSON.stringify(generated.studyPlan),
        memoryHooksJson: JSON.stringify(generated.memoryHooks),
      },
      update: {
        acronymsJson: JSON.stringify(generated.acronyms),
        studyPlanJson: JSON.stringify(generated.studyPlan),
        memoryHooksJson: JSON.stringify(generated.memoryHooks),
      },
    });

    return NextResponse.json({
      studyTricks: {
        id: saved.id,
        documentId: doc.id,
        acronyms: generated.acronyms,
        studyPlan: generated.studyPlan,
        memoryHooks: generated.memoryHooks,
        updatedAt: saved.updatedAt,
      },
    });
  } catch (err) {
    console.error("POST /api/documents/[id]/tricks failed:", err);
    return NextResponse.json(
      { error: "Failed to regenerate study tricks." },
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
    const validated = UpdateTricksSchema.safeParse(body);
    if (!validated.success) {
      return NextResponse.json(
        { error: validated.error.issues[0]?.message ?? "Invalid study tricks data." },
        { status: 400 }
      );
    }

    const doc = await prisma.document.findUnique({ where: { id } });
    if (!doc) {
      return NextResponse.json({ error: "Document not found." }, { status: 404 });
    }

    const saved = await prisma.studyTrick.upsert({
      where: { documentId: doc.id },
      create: {
        documentId: doc.id,
        acronymsJson: JSON.stringify(validated.data.acronyms),
        studyPlanJson: JSON.stringify(validated.data.studyPlan),
        memoryHooksJson: JSON.stringify(validated.data.memoryHooks),
      },
      update: {
        acronymsJson: JSON.stringify(validated.data.acronyms),
        studyPlanJson: JSON.stringify(validated.data.studyPlan),
        memoryHooksJson: JSON.stringify(validated.data.memoryHooks),
      },
    });

    return NextResponse.json({
      studyTricks: {
        id: saved.id,
        documentId: doc.id,
        acronyms: validated.data.acronyms,
        studyPlan: validated.data.studyPlan,
        memoryHooks: validated.data.memoryHooks,
        updatedAt: saved.updatedAt,
      },
    });
  } catch (err) {
    console.error("PUT /api/documents/[id]/tricks failed:", err);
    return NextResponse.json(
      { error: "Failed to save study tricks." },
      { status: 500 }
    );
  }
}
