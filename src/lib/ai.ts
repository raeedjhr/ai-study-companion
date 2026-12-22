import { z } from "zod";
import { rankPagesByQuery, tokenize, type IndexedPage } from "./chunker";
import { extractCitations, formatCitation } from "./citations";
import {
  buildCompleteSlideNotes,
  buildDeckGroundedDistractors,
  buildStudyTricks,
  ensureCompleteSlideCoverage,
  extractAllSlideLines,
  deriveSlideHeading,
  type SourceKind,
  type GeneratedStudyTricks,
} from "./slideStudyEngine";
import type { Difficulty } from "./adaptive";
import type { CornellCue, CornellNoteSection } from "@/types/study";

export type AIProviderName = "openai" | "gemini" | "demo";

export interface ProviderStatus {
  configuredProvider: AIProviderName;
  activeProvider: AIProviderName;
  demoMode: boolean;
  model: string;
}

export interface GeneratedTopic {
  name: string;
  description: string;
  sourcePages: number[];
}

export type { CornellCue, CornellNoteSection, GeneratedStudyTricks };

export interface GeneratedCornellNote {
  cues: CornellCue[];
  notes: CornellNoteSection[];
  summary: string;
}

export interface GeneratedFlashcard {
  topicName: string;
  front: string;
  back: string;
  pageNumber: number;
}

export interface GeneratedExamQuestion {
  documentId: string;
  topicId: string | null;
  topicName: string;
  type: "mcq" | "short_answer";
  difficulty: Difficulty;
  prompt: string;
  options: string[] | null;
  correctAnswer: string;
  rubric: string | null;
  explanation: string;
  pageNumber: number;
}

export interface ShortAnswerGrade {
  score: number;
  isCorrect: boolean;
  feedback: string;
}

export interface TutorResponse {
  answer: string;
  citedPages: number[];
  covered: boolean;
  provider: AIProviderName;
}

export function getProviderStatus(): ProviderStatus {
  const raw = (process.env.AI_PROVIDER ?? "demo").toLowerCase().trim();
  const hasOpenAI = Boolean(process.env.OPENAI_API_KEY?.trim());
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());

  if (raw === "openai" && hasOpenAI) {
    return {
      configuredProvider: "openai",
      activeProvider: "openai",
      demoMode: false,
      model: process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini",
    };
  }

  if (raw === "gemini" && hasGemini) {
    return {
      configuredProvider: "gemini",
      activeProvider: "gemini",
      demoMode: false,
      model: process.env.GEMINI_MODEL?.trim() || "gemini-2.0-flash",
    };
  }

  const configuredProvider: AIProviderName =
    raw === "openai" || raw === "gemini" ? raw : "demo";

  return {
    configuredProvider,
    activeProvider: "demo",
    demoMode: true,
    model: "demo-grounded-engine",
  };
}

function stripJsonFences(raw: string): string {
  return raw
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

async function callLLM(
  systemPrompt: string,
  userPrompt: string,
  jsonMode = false
): Promise<string | null> {
  const status = getProviderStatus();
  if (status.activeProvider === "demo") return null;

  try {
    if (status.activeProvider === "openai") {
      const apiKey = process.env.OPENAI_API_KEY!.trim();
      const body: Record<string, unknown> = {
        model: status.model,
        temperature: 0.2,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      };
      if (jsonMode) {
        body.response_format = { type: "json_object" };
      }

      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return data.choices?.[0]?.message?.content ?? null;
    }

    if (status.activeProvider === "gemini") {
      const apiKey = process.env.GEMINI_API_KEY!.trim();
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        status.model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature: 0.2,
            ...(jsonMode ? { responseMimeType: "application/json" } : {}),
          },
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      return data.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
    }
  } catch (err) {
    console.warn("AI provider call failed, falling back to grounded demo mode:", err);
  }
  return null;
}

/**
 * Splits pages into non-truncating batches so EVERY slide/page (`1..N`) is processed
 * by real LLMs regardless of document length (eliminates the old 16,000-char cutoff).
 */
export function batchPagesByChars(
  pages: IndexedPage[],
  maxBatchChars = 14000,
  sourceType: SourceKind = "pdf"
): IndexedPage[][] {
  const ordered = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  const batches: IndexedPage[][] = [];
  let current: IndexedPage[] = [];
  let currentLen = 0;
  const label = sourceType === "pptx" ? "Slide" : "Page";

  for (const p of ordered) {
    const blockLen = p.content.length + label.length + 16;
    if (current.length > 0 && currentLen + blockLen > maxBatchChars) {
      batches.push(current);
      current = [];
      currentLen = 0;
    }
    current.push(p);
    currentLen += blockLen;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

function buildIndexedContext(
  pages: IndexedPage[],
  sourceType: SourceKind = "pdf"
): string {
  const label = sourceType === "pptx" ? "Slide" : "Page";
  return [...pages]
    .sort((a, b) => a.pageNumber - b.pageNumber)
    .map((p) => `[${label} ${p.pageNumber}]\n${p.content}`)
    .join("\n\n")
    .trim();
}

function clampPage(pageNumber: number, maxPage: number): number {
  if (maxPage <= 0) return 1;
  return Math.min(maxPage, Math.max(1, Math.round(pageNumber)));
}

// ---------- Topic Extraction ----------

const TopicsSchema = z.object({
  topics: z
    .array(
      z.object({
        name: z.string().min(2).max(80),
        description: z.string().min(5).max(240),
        sourcePages: z.array(z.number().int().min(1)).min(1),
      })
    )
    .min(1)
    .max(8),
});

export async function extractTopics(
  title: string,
  pages: IndexedPage[],
  sourceType: SourceKind = "pdf"
): Promise<GeneratedTopic[]> {
  const maxPage = Math.max(...pages.map((p) => p.pageNumber), 1);
  const status = getProviderStatus();

  if (!status.demoMode) {
    const raw = await callLLM(
      'You are an academic curriculum analyzer. Extract 5 to 8 distinct core study topics covering the ENTIRE document (do not skip later slides/pages). Return valid JSON matching { "topics": [{ "name": string, "description": string, "sourcePages": number[] }] }.',
      `Document title: ${title}\n\n${buildIndexedContext(pages, sourceType)}`,
      true
    );

    if (raw) {
      try {
        const parsed = TopicsSchema.parse(JSON.parse(stripJsonFences(raw)));
        return parsed.topics.map((t) => ({
          name: t.name.trim(),
          description: t.description.trim(),
          sourcePages: Array.from(
            new Set(t.sourcePages.map((p) => clampPage(p, maxPage)))
          ).sort((a, b) => a - b),
        }));
      } catch {
        // fall through to demo engine
      }
    }
  }

  // Deterministic Demo Mode topic extraction spanning the FULL document (1..N)
  const ordered = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  const targetCount = Math.min(
    8,
    Math.max(ordered.length >= 5 ? 5 : ordered.length, Math.min(7, ordered.length))
  );
  const stride = ordered.length / Math.max(1, targetCount);
  const topics: GeneratedTopic[] = [];
  const usedNames = new Set<string>();

  for (let i = 0; i < targetCount; i++) {
    const startIdx = Math.floor(i * stride);
    const endIdx = Math.min(ordered.length - 1, Math.max(startIdx, Math.floor((i + 1) * stride) - 1));
    const rep = ordered[startIdx];
    let name = deriveSlideHeading(rep.content, rep.pageNumber);
    if (name.length > 48) {
      name = name.split(/[,;&—–]/)[0].trim().slice(0, 48);
    }
    if (usedNames.has(name.toLowerCase())) {
      name = `${name} (${sourceType === "pptx" ? "Slide" : "p."} ${rep.pageNumber})`;
    }
    usedNames.add(name.toLowerCase());

    const lines = extractAllSlideLines(rep.content).filter((l) => l !== name);
    const description =
      lines[0]?.slice(0, 160) ||
      `Key definitions and concepts covered on ${sourceType === "pptx" ? "Slide" : "page"} ${rep.pageNumber}.`;

    topics.push({
      name,
      description: description.endsWith(".") ? description : `${description}.`,
      sourcePages: ordered.slice(startIdx, endIdx + 1).map((p) => p.pageNumber),
    });
  }

  if (topics.length === 0) {
    topics.push({
      name: title.slice(0, 48) || "Core Concepts",
      description: "Primary ideas and definitions extracted from the uploaded material.",
      sourcePages: [1],
    });
  }

  return topics;
}

// ---------- Cornell Notes (100% Slide Coverage, Zero Truncation) ----------

const CornellSchema = z.object({
  cues: z
    .array(
      z.object({
        question: z.string().min(5),
        tag: z.string().min(2).max(40),
        pageNumber: z.number().int().min(1),
      })
    )
    .min(1),
  notes: z
    .array(
      z.object({
        heading: z.string().min(2),
        pageNumber: z.number().int().min(1).optional(),
        bullets: z.array(z.string().min(3)).min(1),
        extraExplanation: z.string().optional(),
      })
    )
    .min(1),
  summary: z.string().min(15),
});

export async function generateCornellNotes(
  title: string,
  pages: IndexedPage[],
  sourceType: SourceKind = "pdf"
): Promise<GeneratedCornellNote> {
  const ordered = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  const maxPage = Math.max(...ordered.map((p) => p.pageNumber), 1);
  const status = getProviderStatus();
  const citeLabel = sourceType === "pptx" ? "[Slide X]" : "[p. X]";

  if (!status.demoMode) {
    const batches = batchPagesByChars(ordered, 12000, sourceType);
    const mergedCues: CornellCue[] = [];
    const mergedNotes: CornellNoteSection[] = [];
    const summaries: string[] = [];

    for (const batch of batches) {
      const batchPages = batch.map((p) => p.pageNumber).join(", ");
      const raw = await callLLM(
        `You are a strict academic note-taker creating 100% complete 3-zone Cornell Notes.
MANDATORY RULES:
1. Cover EVERY single ${sourceType === "pptx" ? "slide" : "page"} in this batch (${batchPages}) — skip NONE.
2. Include EVERY key point, term, definition, formula, list item, table row, and speaker note from each slide as bullets citing ${citeLabel}.
3. Place any helpful conceptual clarification in "extraExplanation" (strictly factual, ZERO fabricated facts/stats, NEVER attribute outside info to the slide).
4. Return JSON: { "cues": [{ "question": string, "tag": string, "pageNumber": number }], "notes": [{ "heading": string, "pageNumber": number, "bullets": string[], "extraExplanation": string }], "summary": string }.`,
        `Document title: ${title}\n\n${buildIndexedContext(batch, sourceType)}`,
        true
      );

      if (raw) {
        try {
          const parsed = CornellSchema.parse(JSON.parse(stripJsonFences(raw)));
          for (const c of parsed.cues) {
            mergedCues.push({
              ...c,
              pageNumber: clampPage(c.pageNumber, maxPage),
            });
          }
          for (const n of parsed.notes) {
            mergedNotes.push({
              heading: n.heading,
              pageNumber: n.pageNumber ? clampPage(n.pageNumber, maxPage) : undefined,
              bullets: n.bullets,
              extraExplanation: n.extraExplanation?.trim() || undefined,
            });
          }
          summaries.push(parsed.summary.trim());
        } catch {
          // leave missing slides to be backfilled by ensureCompleteSlideCoverage
        }
      }
    }

    if (mergedNotes.length > 0) {
      const baseResult: GeneratedCornellNote = {
        cues: mergedCues,
        notes: mergedNotes,
        summary: summaries.join(" "),
      };
      return ensureCompleteSlideCoverage(baseResult, ordered, sourceType);
    }
  }

  // Deterministic Demo Mode: 100% complete slide coverage with ZERO truncation
  return buildCompleteSlideNotes(title, ordered, sourceType);
}

// ---------- Study Tricks, Acronyms & Memory Aids ----------

const StudyTricksSchema = z.object({
  acronyms: z.array(
    z.object({
      acronym: z.string().min(2).max(16),
      title: z.string().min(2).max(100),
      mnemonicPhrase: z.string().min(2).max(160),
      entries: z
        .array(
          z.object({
            letter: z.string().min(1).max(3),
            term: z.string().min(2).max(80),
            pageNumber: z.number().int().min(1),
          })
        )
        .min(2),
      sourcePages: z.array(z.number().int().min(1)).min(1),
    })
  ),
  studyPlan: z.object({
    recommendedOrder: z.array(
      z.object({
        phase: z.string().min(2),
        rangeLabel: z.string().min(2),
        pageNumbers: z.array(z.number().int().min(1)),
        goal: z.string().min(5),
      })
    ),
    activeRecallSteps: z.array(z.string().min(5)),
    spacedRepetitionTip: z.string().min(5),
    examTraps: z.array(
      z.object({
        label: z.string().min(2),
        detail: z.string().min(5),
        pageNumber: z.number().int().min(1),
      })
    ),
  }),
  memoryHooks: z.array(
    z.object({
      concept: z.string().min(2),
      slideDefinition: z.string().min(5),
      memoryAid: z.string().min(5),
      pageNumber: z.number().int().min(1),
    })
  ),
});

export async function generateStudyTricks(
  title: string,
  pages: IndexedPage[],
  sourceType: SourceKind = "pdf"
): Promise<GeneratedStudyTricks> {
  const ordered = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  const maxPage = Math.max(...ordered.map((p) => p.pageNumber), 1);
  const status = getProviderStatus();

  if (!status.demoMode) {
    const context = buildIndexedContext(ordered.slice(0, 60), sourceType);
    const raw = await callLLM(
      `You are a memory coach building Study Tricks, Acronyms, and Exam Traps STRICTLY from the uploaded slides.
RULES:
1. Every acronym letter MUST map verbatim to a real term/step from the slides with exact pageNumber.
2. Never invent fake facts, stats, or definitions.
3. In memoryHooks, keep "slideDefinition" strictly grounded in the slide text and label the hook/analogy inside "memoryAid".
4. Return JSON matching { "acronyms": [...], "studyPlan": { "recommendedOrder": [...], "activeRecallSteps": [...], "spacedRepetitionTip": string, "examTraps": [...] }, "memoryHooks": [...] }.`,
      `Document title: ${title}\n\n${context}`,
      true
    );

    if (raw) {
      try {
        const parsed = StudyTricksSchema.parse(JSON.parse(stripJsonFences(raw)));
        return {
          acronyms: parsed.acronyms.map((a) => ({
            ...a,
            entries: a.entries.map((e) => ({ ...e, pageNumber: clampPage(e.pageNumber, maxPage) })),
            sourcePages: Array.from(new Set(a.sourcePages.map((p) => clampPage(p, maxPage)))),
          })),
          studyPlan: {
            ...parsed.studyPlan,
            examTraps: parsed.studyPlan.examTraps.map((t) => ({
              ...t,
              pageNumber: clampPage(t.pageNumber, maxPage),
            })),
          },
          memoryHooks: parsed.memoryHooks.map((h) => ({
            ...h,
            pageNumber: clampPage(h.pageNumber, maxPage),
          })),
        };
      } catch {
        // fall through to deterministic grounded engine
      }
    }
  }

  return buildStudyTricks(title, ordered, sourceType);
}

// ---------- Flashcards ----------

const FlashcardsSchema = z.object({
  flashcards: z
    .array(
      z.object({
        topicName: z.string(),
        front: z.string().min(5),
        back: z.string().min(5),
        pageNumber: z.number().int().min(1),
      })
    )
    .min(1),
});

export async function generateFlashcards(
  title: string,
  pages: IndexedPage[],
  topics: Array<{ name: string; sourcePages: number[] }>,
  count = 8,
  sourceType: SourceKind = "pdf"
): Promise<GeneratedFlashcard[]> {
  const maxPage = Math.max(...pages.map((p) => p.pageNumber), 1);
  const status = getProviderStatus();

  if (!status.demoMode) {
    const raw = await callLLM(
      `You are an instructional designer creating spaced-repetition flashcards grounded strictly in the uploaded lecture.
Generate exactly ${count} concise, testable question-answer cards linked to exact pageNumber and matching one of the provided topic names.
Return JSON: { "flashcards": [{ "topicName": string, "front": string, "back": string, "pageNumber": number }] }.`,
      `Document: ${title}\nTopics: ${topics.map((t) => t.name).join(", ")}\n\n${buildIndexedContext(
        pages.slice(0, 40),
        sourceType
      )}`,
      true
    );

    if (raw) {
      try {
        const parsed = FlashcardsSchema.parse(JSON.parse(stripJsonFences(raw)));
        return parsed.flashcards.slice(0, count).map((f) => ({
          topicName: f.topicName.trim(),
          front: f.front.trim(),
          back: f.back.trim(),
          pageNumber: clampPage(f.pageNumber, maxPage),
        }));
      } catch {
        // fall through
      }
    }
  }

  // Deterministic Demo Mode flashcard generation
  const cards: GeneratedFlashcard[] = [];
  const pageMap = new Map(pages.map((p) => [p.pageNumber, p]));
  const topicPool =
    topics.length > 0
      ? topics
      : [{ name: title.slice(0, 40) || "General", sourcePages: [pages[0]?.pageNumber ?? 1] }];

  for (let i = 0; i < count; i++) {
    const topic = topicPool[i % topicPool.length];
    const pageNum =
      topic.sourcePages[i % topic.sourcePages.length] ??
      pages[i % pages.length]?.pageNumber ??
      1;
    const page = pageMap.get(pageNum) ?? pages[i % pages.length];
    if (!page) break;

    const lines = extractAllSlideLines(page.content).filter((l) => l.length >= 20);
    const chosen = lines[Math.floor(i / topicPool.length) % Math.max(1, lines.length)];
    const heading = deriveSlideHeading(page.content, page.pageNumber);
    const cite = formatCitation(page.pageNumber, sourceType);

    const colonMatch = chosen?.match(/^([A-Za-z0-9\s()\-/]{3,42}):\s+(.{18,})$/);
    if (colonMatch) {
      cards.push({
        topicName: topic.name,
        front: `What is ${colonMatch[1].trim()}?`,
        back: `${colonMatch[2].trim()} ${cite}`,
        pageNumber: page.pageNumber,
      });
    } else if (chosen) {
      const promptVariant = i % 3;
      const unitLabel = sourceType === "pptx" ? "Slide" : "page";
      const front =
        promptVariant === 0
          ? `Key Concept (${heading}): Explain the core idea from ${unitLabel} ${page.pageNumber}.`
          : promptVariant === 1
          ? `According to "${heading}", what is an important principle to remember?`
          : `Summarize a key fact about ${topic.name} from the notes.`;
      cards.push({
        topicName: topic.name,
        front,
        back: `${chosen} ${cite}`,
        pageNumber: page.pageNumber,
      });
    } else {
      cards.push({
        topicName: topic.name,
        front: `What is the main focus of "${heading}"?`,
        back: `${page.content.slice(0, 180).trim()} ${cite}`,
        pageNumber: page.pageNumber,
      });
    }
  }

  return cards;
}

// ---------- Exam Question Generation ----------

export interface ExamGenerationContext {
  documentId: string;
  documentTitle: string;
  sourceType?: SourceKind;
  pages: IndexedPage[];
  topicId: string | null;
  topicName: string;
  sourcePages: number[];
  count: number;
  startDifficulty: Difficulty;
}

const ExamQuestionsSchema = z.object({
  questions: z
    .array(
      z.object({
        type: z.enum(["mcq", "short_answer"]),
        difficulty: z.enum(["easy", "medium", "hard"]),
        prompt: z.string().min(10),
        options: z.array(z.string()).length(4).nullable(),
        correctAnswer: z.string().min(2),
        rubric: z.string().nullable(),
        explanation: z.string().min(10),
        pageNumber: z.number().int().min(1),
      })
    )
    .min(1),
});

function deterministicShuffle<T>(arr: T[], seed: number): T[] {
  const copy = [...arr];
  let s = Math.abs(seed) + 1;
  for (let i = copy.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) % 4294967296;
    const j = s % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export async function generateExamQuestions(
  contexts: ExamGenerationContext[],
  allDocsPages: Map<string, IndexedPage[]>
): Promise<GeneratedExamQuestion[]> {
  const results: GeneratedExamQuestion[] = [];
  const difficulties: Difficulty[] = ["easy", "medium", "hard"];
  const status = getProviderStatus();

  for (const ctx of contexts) {
    if (ctx.count <= 0) continue;
    const sourceType: SourceKind = ctx.sourceType ?? "pdf";
    const maxPage = Math.max(...ctx.pages.map((p) => p.pageNumber), 1);
    const relevantPages = ctx.pages.filter(
      (p) => ctx.sourcePages.length === 0 || ctx.sourcePages.includes(p.pageNumber)
    );
    const pagesForContext = relevantPages.length > 0 ? relevantPages : ctx.pages;
    const citeLabel = sourceType === "pptx" ? "[Slide X]" : "[p. X]";

    if (!status.demoMode) {
      const raw = await callLLM(
        `You are an exam writer creating rigorous university-level exam questions strictly from the provided excerpts.
Generate ${ctx.count} question(s) for "${ctx.topicName}". Mix roughly 75% "mcq" (4 plausible deck-grounded options, correctAnswer matching one option verbatim) and 25% "short_answer" (options: null, clear grading rubric).
Include exact pageNumber and an explanation with ${citeLabel} citation.
Return JSON: { "questions": [{ "type": "mcq"|"short_answer", "difficulty": "easy"|"medium"|"hard", "prompt": string, "options": string[]|null, "correctAnswer": string, "rubric": string|null, "explanation": string, "pageNumber": number }] }.`,
        `Document: ${ctx.documentTitle}\nScope: ${ctx.topicName}\nStarting Difficulty: ${ctx.startDifficulty}\n\n${buildIndexedContext(
          pagesForContext,
          sourceType
        )}`,
        true
      );

      if (raw) {
        try {
          const parsed = ExamQuestionsSchema.parse(JSON.parse(stripJsonFences(raw)));
          for (const q of parsed.questions.slice(0, ctx.count)) {
            const pNum = clampPage(q.pageNumber, maxPage);
            results.push({
              documentId: ctx.documentId,
              topicId: ctx.topicId,
              topicName: ctx.topicName,
              type: q.type,
              difficulty: q.difficulty,
              prompt: q.prompt.trim(),
              options: q.type === "mcq" ? q.options : null,
              correctAnswer: q.correctAnswer.trim(),
              rubric: q.rubric?.trim() ?? null,
              explanation: /\[(?:p\.|page|slide)/i.test(q.explanation)
                ? q.explanation.trim()
                : `${q.explanation.trim()} ${formatCitation(pNum, sourceType)}`,
              pageNumber: pNum,
            });
          }
          continue;
        } catch {
          // fall through to demo mode for this context
        }
      }
    }

    // Deterministic Demo Mode generator strictly grounded in deck statements (ZERO ML fallbacks)
    const allPagesForDoc = allDocsPages.get(ctx.documentId) ?? ctx.pages;
    const baseDiffIdx = difficulties.indexOf(ctx.startDifficulty);

    for (let i = 0; i < ctx.count; i++) {
      const page = pagesForContext[i % pagesForContext.length] ?? ctx.pages[0];
      if (!page) break;
      const lines = extractAllSlideLines(page.content).filter(
        (l) => l.length >= 22 && !/^Speaker Notes:/i.test(l)
      );
      const heading = deriveSlideHeading(page.content, page.pageNumber);
      const chosen =
        lines[i % Math.max(1, lines.length)] ??
        page.content.replace(/\s+/g, " ").slice(0, 150);
      const trimmedChosen = chosen.slice(0, 130).trim();
      const diff =
        difficulties[Math.min(2, Math.max(0, baseDiffIdx + (i % 3 === 2 ? 1 : 0)))];
      const isShortAnswer = (results.length + 1) % 4 === 0;
      const cite = formatCitation(page.pageNumber, sourceType);

      if (isShortAnswer) {
        const keywords = Array.from(new Set(tokenize(chosen))).slice(0, 5);
        results.push({
          documentId: ctx.documentId,
          topicId: ctx.topicId,
          topicName: ctx.topicName,
          type: "short_answer",
          difficulty: diff === "easy" ? "medium" : diff,
          prompt: `In your own words, explain the key principle of "${ctx.topicName}" covered under "${heading}" ${cite}.`,
          options: null,
          correctAnswer: chosen,
          rubric: `Answer should reference key concepts such as: ${keywords.join(", ")}.`,
          explanation: `Reference answer from the uploaded material: ${chosen} ${cite}`,
          pageNumber: page.pageNumber,
        });
      } else {
        const distractors = buildDeckGroundedDistractors(
          trimmedChosen,
          allPagesForDoc,
          page.pageNumber,
          ctx.topicName
        );
        const options = deterministicShuffle(
          [trimmedChosen, ...distractors],
          page.pageNumber * 31 + results.length * 17
        );
        results.push({
          documentId: ctx.documentId,
          topicId: ctx.topicId,
          topicName: ctx.topicName,
          type: "mcq",
          difficulty: diff,
          prompt: `Which statement accurately reflects "${heading}" (${ctx.topicName}) according to the uploaded ${
            sourceType === "pptx" ? "slides" : "notes"
          }?`,
          options,
          correctAnswer: trimmedChosen,
          rubric: null,
          explanation: `Correct statement directly supported by ${cite}: "${trimmedChosen}" ${cite}`,
          pageNumber: page.pageNumber,
        });
      }
    }
  }

  return results;
}

// ---------- Short-Answer Grading ----------

const GradeSchema = z.object({
  score: z.number().min(0).max(1),
  feedback: z.string().min(5),
});

export async function gradeShortAnswer(input: {
  prompt: string;
  userAnswer: string;
  correctAnswer: string;
  rubric: string | null;
  pageNumber: number;
  sourceType?: SourceKind;
}): Promise<ShortAnswerGrade> {
  const answer = input.userAnswer.trim();
  const cite = formatCitation(input.pageNumber, input.sourceType);
  if (!answer) {
    return {
      score: 0,
      isCorrect: false,
      feedback: `No answer provided. Expected key concept: ${input.correctAnswer} ${cite}`,
    };
  }

  const raw = await callLLM(
    `You are a fair academic grader. Score the student's short answer between 0.0 and 1.0 against the reference answer and rubric. Return JSON: { "score": number, "feedback": string }. Always cite ${cite} in feedback.`,
    `Question: ${input.prompt}\nReference Answer: ${input.correctAnswer}\nRubric: ${
      input.rubric ?? "Cover the core idea accurately."
    }\nStudent Answer: ${answer}`,
    true
  );

  if (raw) {
    try {
      const parsed = GradeSchema.parse(JSON.parse(stripJsonFences(raw)));
      const score = Number(parsed.score.toFixed(2));
      return {
        score,
        isCorrect: score >= 0.7,
        feedback: /\[(?:p\.|page|slide)/i.test(parsed.feedback)
          ? parsed.feedback.trim()
          : `${parsed.feedback.trim()} ${cite}`,
      };
    } catch {
      // fall through
    }
  }

  const expectedTerms = Array.from(
    new Set([...tokenize(input.correctAnswer), ...tokenize(input.rubric ?? "")])
  );
  const studentTokens = new Set(tokenize(answer));
  const matched: string[] = [];
  const missed: string[] = [];

  for (const term of expectedTerms) {
    const hit =
      studentTokens.has(term) ||
      (term.length >= 4 &&
        Array.from(studentTokens).some((st) => st.startsWith(term) || term.startsWith(st)));
    if (hit) matched.push(term);
    else missed.push(term);
  }

  const overlap = expectedTerms.length > 0 ? matched.length / expectedTerms.length : 0.5;
  const wordBonus = answer.split(/\s+/).length >= 8 ? 0.1 : 0;
  const rawScore = Math.min(1, overlap * 1.15 + wordBonus);
  const score = Number(rawScore.toFixed(2));
  const isCorrect = score >= 0.65;

  if (isCorrect) {
    return {
      score,
      isCorrect: true,
      feedback: `Strong answer (${Math.round(score * 100)}%). Covered key concepts (${matched
        .slice(0, 4)
        .join(", ")}) matching the source ${cite}.`,
    };
  }

  return {
    score,
    isCorrect: false,
    feedback: `Partial/needs review (${Math.round(score * 100)}%). ${
      matched.length > 0 ? `Good mention of: ${matched.slice(0, 3).join(", ")}. ` : ""
    }Strengthen your response with: ${missed.slice(0, 4).join(", ")} ${cite}.`,
  };
}

// ---------- Grounded AI Tutor ----------

export async function answerTutorQuestion(input: {
  documentTitle: string;
  sourceType?: SourceKind;
  pages: IndexedPage[];
  question: string;
  history: Array<{ role: "user" | "assistant"; content: string }>;
}): Promise<TutorResponse> {
  const status = getProviderStatus();
  const sourceType: SourceKind = input.sourceType ?? "pdf";
  const maxPage = Math.max(...input.pages.map((p) => p.pageNumber), 1);
  const ranked = rankPagesByQuery(input.pages, input.question, 4);

  const topScore = ranked[0]?.score ?? 0;
  const topMatches = ranked[0]?.matchedTerms.length ?? 0;
  const notCoveredMsg =
    "This topic is not covered in the uploaded material. Try asking about a concept present in your lecture slides, or upload a document covering that subject.";

  if (ranked.length === 0 || (topScore < 0.85 && topMatches < 1)) {
    return {
      answer: notCoveredMsg,
      citedPages: [],
      covered: false,
      provider: status.activeProvider,
    };
  }

  const label = sourceType === "pptx" ? "Slide" : "Page";
  const citeFmt = sourceType === "pptx" ? "[Slide X]" : "[p. X]";
  const contextBlock = ranked
    .map((r) => `[${label} ${r.pageNumber}]\n${r.content}`)
    .join("\n\n---\n\n");

  const systemPrompt = `You are a strictly grounded AI Study Tutor for "${input.documentTitle}".
STRICT RULES:
1. Answer ONLY using facts present in the provided [${label} X] excerpts below.
2. Every factual claim MUST include an inline citation in exact ${citeFmt} format.
3. Never invent page/slide numbers or bring in outside knowledge.
4. If the question is NOT answered by the excerpts, respond strictly with: "${notCoveredMsg}"

SOURCE EXCERPTS:
${contextBlock}`;

  const historySnippet = input.history
    .slice(-6)
    .map((m) => `${m.role === "user" ? "Student" : "Tutor"}: ${m.content}`)
    .join("\n");

  const raw = await callLLM(
    systemPrompt,
    `${historySnippet ? `Recent conversation:\n${historySnippet}\n\n` : ""}Student question: ${
      input.question
    }`,
    false
  );

  if (raw) {
    const trimmed = raw.trim();
    const lower = trimmed.toLowerCase();
    const abstained =
      lower.includes("not covered in the uploaded material") ||
      lower.includes("not mentioned in the uploaded");
    const extracted = extractCitations(trimmed, maxPage);
    return {
      answer: trimmed,
      citedPages: abstained ? [] : extracted.validPages,
      covered: !abstained,
      provider: status.activeProvider,
    };
  }

  const citedSet = new Set<number>();
  const bullets: string[] = [];

  for (const page of ranked.slice(0, 3)) {
    if (page.score < 0.65 && bullets.length > 0) continue;
    const lines = extractAllSlideLines(page.content);
    const termSet = page.matchedTerms.map((t) => t.toLowerCase());
    const scoredLines = lines
      .map((s) => {
        const sl = s.toLowerCase();
        const hits = termSet.filter((t) => sl.includes(t)).length;
        return { sentence: s, hits };
      })
      .filter((x) => x.hits > 0)
      .sort((a, b) => b.hits - a.hits);

    const best = scoredLines.slice(0, 2);
    if (best.length === 0) continue;

    citedSet.add(page.pageNumber);
    for (const item of best) {
      bullets.push(`- ${item.sentence} ${formatCitation(page.pageNumber, sourceType)}`);
    }
  }

  if (bullets.length === 0) {
    return {
      answer: notCoveredMsg,
      citedPages: [],
      covered: false,
      provider: "demo",
    };
  }

  const citedPages = Array.from(citedSet).sort((a, b) => a - b);
  const intro = `Based on the uploaded lecture material (${citedPages
    .map((p) => formatCitation(p, sourceType))
    .join(", ")}), here is what the document states:`;

  return {
    answer: `${intro}\n\n${bullets.join("\n")}\n\nClick any citation pill above to inspect the exact source excerpt.`,
    citedPages,
    covered: true,
    provider: "demo",
  };
}
