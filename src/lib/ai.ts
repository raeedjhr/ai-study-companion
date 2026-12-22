import { z } from "zod";
import { rankPagesByQuery, tokenize, type IndexedPage } from "./chunker";
import { extractCitations, formatCitation } from "./citations";
import type { Difficulty } from "./adaptive";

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

export interface CornellCue {
  question: string;
  tag: string;
  pageNumber: number;
}

export interface CornellNoteSection {
  heading: string;
  bullets: string[];
}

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
  score: number; // 0..1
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

async function callLLM(systemPrompt: string, userPrompt: string, jsonMode = false): Promise<string | null> {
  const status = getProviderStatus();
  if (status.activeProvider === "demo") return null;

  try {
    if (status.activeProvider === "openai") {
      const apiKey = process.env.OPENAI_API_KEY!.trim();
      const body: Record<string, unknown> = {
        model: status.model,
        temperature: 0.3,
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
            temperature: 0.3,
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
    console.warn("AI provider call failed, falling back to demo mode:", err);
  }
  return null;
}

function buildIndexedContext(pages: IndexedPage[], maxChars = 16000): string {
  let out = "";
  for (const p of pages) {
    const block = `[Page ${p.pageNumber}]\n${p.content}\n\n`;
    if (out.length + block.length > maxChars) break;
    out += block;
  }
  return out.trim();
}

function extractSentences(text: string): string[] {
  return text
    .replace(/\r\n/g, "\n")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/^[-*•]\s*/, "").replace(/^#+\s*/, "").trim())
    .filter((s) => s.length >= 28 && s.length <= 260);
}

function derivePageHeading(content: string, fallbackIndex: number): string {
  const firstLine = content
    .split("\n")
    .map((l) => l.replace(/^#+\s*/, "").trim())
    .find((l) => l.length >= 3);
  if (firstLine && firstLine.length <= 68 && !firstLine.endsWith(".")) {
    return firstLine.replace(/[:\-–]+$/, "").trim();
  }
  const topTerms = Array.from(new Set(tokenize(content))).slice(0, 3);
  if (topTerms.length > 0) {
    return topTerms.map((t) => t.charAt(0).toUpperCase() + t.slice(1)).join(" ");
  }
  return `Section ${fallbackIndex}`;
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
  pages: IndexedPage[]
): Promise<GeneratedTopic[]> {
  const maxPage = Math.max(...pages.map((p) => p.pageNumber), 1);

  const raw = await callLLM(
    "You are an academic curriculum analyzer. Extract 5 to 8 distinct core study topics strictly from the provided page-indexed document. Return valid JSON matching { \"topics\": [{ \"name\": string, \"description\": string, \"sourcePages\": number[] }] }.",
    `Document title: ${title}\n\n${buildIndexedContext(pages)}`,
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

  // Deterministic Demo Mode topic extraction from headings & key concepts
  const topics: GeneratedTopic[] = [];
  const usedNames = new Set<string>();
  const targetCount = Math.min(8, Math.max(pages.length >= 5 ? 5 : pages.length, Math.min(6, pages.length)));

  for (let i = 0; i < pages.length && topics.length < targetCount; i++) {
    const p = pages[i];
    let name = derivePageHeading(p.content, p.pageNumber);
    if (name.length > 48) {
      name = name.split(/[,;&—–]/)[0].trim().slice(0, 48);
    }
    if (usedNames.has(name.toLowerCase())) {
      name = `${name} (Part ${p.pageNumber})`;
    }
    usedNames.add(name.toLowerCase());

    const sentences = extractSentences(p.content);
    const description =
      sentences[0]?.slice(0, 160) ||
      `Key definitions, mechanisms, and applications covered on page ${p.pageNumber}.`;

    topics.push({
      name,
      description: description.endsWith(".") ? description : `${description}.`,
      sourcePages: [p.pageNumber],
    });
  }

  // If fewer than 3 pages exist, derive additional subtopics from salient terms
  if (topics.length === 0) {
    topics.push({
      name: title.slice(0, 48) || "Core Concepts",
      description: "Primary ideas and definitions extracted from the uploaded material.",
      sourcePages: [1],
    });
  }

  return topics;
}

// ---------- Cornell Notes ----------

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
        bullets: z.array(z.string().min(5)).min(1),
      })
    )
    .min(1),
  summary: z.string().min(20),
});

export async function generateCornellNotes(
  title: string,
  pages: IndexedPage[]
): Promise<GeneratedCornellNote> {
  const maxPage = Math.max(...pages.map((p) => p.pageNumber), 1);

  const raw = await callLLM(
    `You are an expert study coach generating 3-zone Cornell Notes from page-indexed lecture material.
Rules:
1. Every bullet in "notes" MUST include inline [p. X] citation(s) matching the source page number.
2. "cues" contains high-yield recall questions, definitions, or exam triggers mapped to their pageNumber.
3. "summary" is a concise synthesis of the full lecture with [p. X] citations.
Return JSON: { "cues": [{ "question": string, "tag": string, "pageNumber": number }], "notes": [{ "heading": string, "bullets": string[] }], "summary": string }.`,
    `Document title: ${title}\n\n${buildIndexedContext(pages)}`,
    true
  );

  if (raw) {
    try {
      const parsed = CornellSchema.parse(JSON.parse(stripJsonFences(raw)));
      return {
        cues: parsed.cues.map((c) => ({
          ...c,
          pageNumber: clampPage(c.pageNumber, maxPage),
        })),
        notes: parsed.notes,
        summary: parsed.summary,
      };
    } catch {
      // fall through
    }
  }

  // Deterministic Demo Mode Cornell Notes
  const cues: CornellCue[] = [];
  const notes: CornellNoteSection[] = [];
  const summaryParts: string[] = [];

  for (const p of pages) {
    const heading = derivePageHeading(p.content, p.pageNumber);
    const sentences = extractSentences(p.content);
    const selected = sentences.slice(0, 4);

    if (selected.length === 0) {
      selected.push(p.content.replace(/\s+/g, " ").trim().slice(0, 200));
    }

    cues.push({
      question: `What are the core takeaways and exam triggers for "${heading}"?`,
      tag: p.pageNumber === 1 ? "Fundamentals" : "Key Concept",
      pageNumber: p.pageNumber,
    });

    notes.push({
      heading,
      bullets: selected.map((s) =>
        s.includes("[p.") ? s : `${s.replace(/\.+$/, "")} ${formatCitation(p.pageNumber)}.`
      ),
    });

    summaryParts.push(`${heading} ${formatCitation(p.pageNumber)}`);
  }

  const summary = `This study sheet synthesizes "${title}" across ${pages.length} indexed ${
    pages.length === 1 ? "page" : "pages"
  }, covering ${summaryParts.join(", ")}. Review the cue questions on the left before checking the cited bullets and focus recall practice on concepts you struggle to summarize aloud.`;

  return { cues, notes, summary };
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
  count = 8
): Promise<GeneratedFlashcard[]> {
  const maxPage = Math.max(...pages.map((p) => p.pageNumber), 1);

  const raw = await callLLM(
    `You are an instructional designer creating spaced-repetition flashcards grounded strictly in the uploaded lecture.
Generate exactly ${count} concise, testable question-answer cards linked to exact pageNumber and matching one of the provided topic names.
Return JSON: { "flashcards": [{ "topicName": string, "front": string, "back": string, "pageNumber": number }] }.`,
    `Document: ${title}\nTopics: ${topics.map((t) => t.name).join(", ")}\n\n${buildIndexedContext(
      pages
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

  // Deterministic Demo Mode flashcard generation
  const cards: GeneratedFlashcard[] = [];
  const pageMap = new Map(pages.map((p) => [p.pageNumber, p]));
  const topicPool =
    topics.length > 0
      ? topics
      : [{ name: title.slice(0, 40) || "General", sourcePages: [pages[0]?.pageNumber ?? 1] }];

  for (let i = 0; i < count; i++) {
    const topic = topicPool[i % topicPool.length];
    const pageNum = topic.sourcePages[i % topic.sourcePages.length] ?? pages[i % pages.length]?.pageNumber ?? 1;
    const page = pageMap.get(pageNum) ?? pages[i % pages.length];
    if (!page) break;

    const sentences = extractSentences(page.content);
    const chosen = sentences[Math.floor(i / topicPool.length) % Math.max(1, sentences.length)];
    const heading = derivePageHeading(page.content, page.pageNumber);

    // Check for "Term: definition" or "Term is ..." pattern
    const colonMatch = chosen?.match(/^([A-Za-z0-9\s()\-/]{3,42}):\s+(.{18,})$/);
    if (colonMatch) {
      cards.push({
        topicName: topic.name,
        front: `What is ${colonMatch[1].trim()}?`,
        back: `${colonMatch[2].trim()} ${formatCitation(page.pageNumber)}`,
        pageNumber: page.pageNumber,
      });
    } else if (chosen) {
      const promptVariant = i % 3;
      const front =
        promptVariant === 0
          ? `Key Concept (${heading}): Explain the core idea summarized on page ${page.pageNumber}.`
          : promptVariant === 1
          ? `According to "${heading}", what is an important principle to remember for the exam?`
          : `Summarize a key fact about ${topic.name} from the lecture notes.`;
      cards.push({
        topicName: topic.name,
        front,
        back: `${chosen} ${formatCitation(page.pageNumber)}`,
        pageNumber: page.pageNumber,
      });
    } else {
      cards.push({
        topicName: topic.name,
        front: `What is the main focus of "${heading}"?`,
        back: `${page.content.slice(0, 180).trim()} ${formatCitation(page.pageNumber)}`,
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

function pickDistractors(
  correctSentence: string,
  allPages: IndexedPage[],
  sourcePage: number
): string[] {
  const candidates: string[] = [];
  for (const p of allPages) {
    if (p.pageNumber === sourcePage) continue;
    const sents = extractSentences(p.content).filter(
      (s) => s.length >= 28 && s.length <= 145 && s !== correctSentence
    );
    candidates.push(...sents);
  }
  const fallbacks = [
    "It guarantees zero error on all unseen test data without validation.",
    "It ignores input features and relies purely on random initialization.",
    "It replaces all training examples with a single global average constant.",
    "It eliminates the need for evaluating model generalization performance.",
  ];
  const unique: string[] = [];
  for (const c of [...candidates, ...fallbacks]) {
    const trimmed = c.slice(0, 130).trim();
    if (!unique.includes(trimmed) && trimmed !== correctSentence.slice(0, 130).trim()) {
      unique.push(trimmed);
    }
    if (unique.length === 3) break;
  }
  return unique;
}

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

  for (const ctx of contexts) {
    if (ctx.count <= 0) continue;
    const maxPage = Math.max(...ctx.pages.map((p) => p.pageNumber), 1);
    const relevantPages = ctx.pages.filter(
      (p) => ctx.sourcePages.length === 0 || ctx.sourcePages.includes(p.pageNumber)
    );
    const pagesForContext = relevantPages.length > 0 ? relevantPages : ctx.pages;

    const raw = await callLLM(
      `You are an exam writer creating rigorous university-level exam questions strictly from the provided lecture excerpts.
Generate ${ctx.count} question(s) for topic "${ctx.topicName}". Mix roughly 75% "mcq" (4 plausible options, correctAnswer matching one option verbatim) and 25% "short_answer" (options: null, clear grading rubric).
Include exact pageNumber and an explanation with [p. X] citation.
Return JSON: { "questions": [{ "type": "mcq"|"short_answer", "difficulty": "easy"|"medium"|"hard", "prompt": string, "options": string[]|null, "correctAnswer": string, "rubric": string|null, "explanation": string, "pageNumber": number }] }.`,
      `Document: ${ctx.documentTitle}\nTarget Topic: ${ctx.topicName}\nStarting Difficulty: ${ctx.startDifficulty}\n\n${buildIndexedContext(
        pagesForContext,
        8000
      )}`,
      true
    );

    if (raw) {
      try {
        const parsed = ExamQuestionsSchema.parse(JSON.parse(stripJsonFences(raw)));
        for (const q of parsed.questions.slice(0, ctx.count)) {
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
            explanation: q.explanation.includes("[p.")
              ? q.explanation.trim()
              : `${q.explanation.trim()} ${formatCitation(clampPage(q.pageNumber, maxPage))}`,
            pageNumber: clampPage(q.pageNumber, maxPage),
          });
        }
        continue;
      } catch {
        // fall through to demo mode for this context
      }
    }

    // Deterministic Demo Mode generator grounded in actual page sentences
    const allPagesForDoc = allDocsPages.get(ctx.documentId) ?? ctx.pages;
    const baseDiffIdx = difficulties.indexOf(ctx.startDifficulty);

    for (let i = 0; i < ctx.count; i++) {
      const page = pagesForContext[i % pagesForContext.length] ?? ctx.pages[0];
      if (!page) break;
      const sentences = extractSentences(page.content);
      const chosen =
        sentences[i % Math.max(1, sentences.length)] ??
        page.content.replace(/\s+/g, " ").slice(0, 150);
      const trimmedChosen = chosen.slice(0, 130).trim();
      const diff =
        difficulties[Math.min(2, Math.max(0, baseDiffIdx + (i % 3 === 2 ? 1 : 0)))];

      const isShortAnswer = (results.length + 1) % 4 === 0;
      const heading = derivePageHeading(page.content, page.pageNumber);

      if (isShortAnswer) {
        const keywords = Array.from(new Set(tokenize(chosen))).slice(0, 5);
        results.push({
          documentId: ctx.documentId,
          topicId: ctx.topicId,
          topicName: ctx.topicName,
          type: "short_answer",
          difficulty: diff === "easy" ? "medium" : diff,
          prompt: `In your own words, explain the key principle of "${ctx.topicName}" covered under "${heading}".`,
          options: null,
          correctAnswer: chosen,
          rubric: `Answer should reference key concepts such as: ${keywords.join(", ")}.`,
          explanation: `Reference answer from the lecture: ${chosen} ${formatCitation(
            page.pageNumber
          )}`,
          pageNumber: page.pageNumber,
        });
      } else {
        const distractors = pickDistractors(trimmedChosen, allPagesForDoc, page.pageNumber);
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
          prompt: `Which of the following statements accurately reflects "${ctx.topicName}" as discussed in the lecture?`,
          options,
          correctAnswer: trimmedChosen,
          rubric: null,
          explanation: `Correct statement directly supported by the lecture notes: "${trimmedChosen}" ${formatCitation(
            page.pageNumber
          )}`,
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
}): Promise<ShortAnswerGrade> {
  const answer = input.userAnswer.trim();
  if (!answer) {
    return {
      score: 0,
      isCorrect: false,
      feedback: `No answer provided. Expected key concept: ${input.correctAnswer} ${formatCitation(
        input.pageNumber
      )}`,
    };
  }

  const raw = await callLLM(
    `You are a fair academic grader. Score the student's short answer between 0.0 and 1.0 against the reference answer and rubric. Return JSON: { "score": number, "feedback": string }. Always cite [p. ${input.pageNumber}] in feedback.`,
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
        feedback: parsed.feedback.includes("[p.")
          ? parsed.feedback.trim()
          : `${parsed.feedback.trim()} ${formatCitation(input.pageNumber)}`,
      };
    } catch {
      // fall through
    }
  }

  // Deterministic Demo Mode rubric grader (concept keyword recall + length check)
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

  const cite = formatCitation(input.pageNumber);
  if (isCorrect) {
    return {
      score,
      isCorrect: true,
      feedback: `Strong answer (${Math.round(score * 100)}%). You covered key concepts (${matched
        .slice(0, 4)
        .join(", ")}) matching the lecture reference ${cite}.`,
    };
  }

  return {
    score,
    isCorrect: false,
    feedback: `Partial/needs review (${Math.round(score * 100)}%). ${
      matched.length > 0
        ? `Good mention of: ${matched.slice(0, 3).join(", ")}. `
        : ""
    }Strengthen your response with: ${missed.slice(0, 4).join(", ")} ${cite}.`,
  };
}

// ---------- Grounded AI Tutor ----------

export async function answerTutorQuestion(input: {
  documentTitle: string;
  pages: IndexedPage[];
  question: string;
  history: Array<{ role: "user" | "assistant"; content: string }>;
}): Promise<TutorResponse> {
  const status = getProviderStatus();
  const maxPage = Math.max(...input.pages.map((p) => p.pageNumber), 1);
  const ranked = rankPagesByQuery(input.pages, input.question, 4);

  // Strict grounding check: if BM25 finds no meaningful lexical match, abstain explicitly
  const topScore = ranked[0]?.score ?? 0;
  const topMatches = ranked[0]?.matchedTerms.length ?? 0;
  const notCoveredMsg =
    "This topic is not covered in the uploaded material. Try asking about a concept present in your lecture pages, or upload a document covering that subject.";

  if (ranked.length === 0 || (topScore < 0.85 && topMatches < 1)) {
    return {
      answer: notCoveredMsg,
      citedPages: [],
      covered: false,
      provider: status.activeProvider,
    };
  }

  const contextBlock = ranked
    .map((r) => `[Page ${r.pageNumber}]\n${r.content}`)
    .join("\n\n---\n\n");

  const systemPrompt = `You are a strictly grounded AI Study Tutor for the document "${input.documentTitle}".
STRICT RULES:
1. Answer ONLY using facts present in the provided [Page X] excerpts below.
2. Every factual claim MUST include an inline page citation in exact [p. X] format (e.g., [p. 4]).
3. Never invent page numbers or bring in outside knowledge.
4. If the user's question is NOT answered by the provided excerpts, respond strictly with: "${notCoveredMsg}"
5. Be concise, clear, and structured with bullet points when helpful.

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

  // Deterministic Demo Mode grounded answer synthesizing the best-matched sentences with exact [p. X] citations
  const citedSet = new Set<number>();
  const bullets: string[] = [];

  for (const page of ranked.slice(0, 3)) {
    if (page.score < 0.65 && bullets.length > 0) continue;
    const sentences = extractSentences(page.content);
    const termSet = page.matchedTerms.map((t) => t.toLowerCase());
    const scoredSentences = sentences
      .map((s) => {
        const sl = s.toLowerCase();
        const hits = termSet.filter((t) => sl.includes(t)).length;
        return { sentence: s, hits };
      })
      .filter((x) => x.hits > 0)
      .sort((a, b) => b.hits - a.hits);

    const best = scoredSentences.slice(0, 2);
    if (best.length === 0) continue;

    citedSet.add(page.pageNumber);
    for (const item of best) {
      bullets.push(`- ${item.sentence} ${formatCitation(page.pageNumber)}`);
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
    .map((p) => formatCitation(p))
    .join(", ")}), here is what the document states:`;

  return {
    answer: `${intro}\n\n${bullets.join("\n")}\n\nClick any page citation pill above to inspect the exact source excerpt.`,
    citedPages,
    covered: true,
    provider: "demo",
  };
}
