import { calculateSM2, computeRetentionScore, isCardDue, type ReviewRating } from "./sm2";
import {
  allocateQuestionsByTopic,
  calculateTopicMastery,
  stepDifficulty,
  type Difficulty,
} from "./adaptive";
import {
  countWords,
  rankPagesByQuery,
  splitRawTextIntoPages,
  tokenize,
  type IndexedPage,
} from "./chunker";
import {
  selectCuratedQuestions,
  type CuratedLecturerQuestion,
  type SubjectQuestionBank,
} from "./questionBank";
import { formatCitation } from "./citations";
import { parsePptxData } from "./pptxParser";
import {
  buildCompleteSlideNotes,
  buildStudyTricks,
  deriveSlideHeading,
  extractAllSlideLines,
  extractDeckGlossary,
  extractTestableFacts,
  isNonTestableSlide,
  selectSlidesForExam,
  synthesizeExamQuestion,
  type GeneratedStudyTricks,
  type SourceKind,
} from "./slideStudyEngine";
import type { CornellCue, CornellNoteSection, ExamScopeMode } from "@/types/study";

const OVERLAY_KEY = "studypilot-static-overlay-v3";
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";

interface StoredDocument {
  id: string;
  subject?: string;
  title: string;
  fileName: string | null;
  sourceType: SourceKind;
  pageCount: number;
  wordCount: number;
  createdAt: string;
  updatedAt: string;
}

interface StoredPage {
  id: string;
  documentId: string;
  pageNumber: number;
  content: string;
  wordCount: number;
}

interface StoredTopic {
  id: string;
  documentId: string;
  name: string;
  description: string;
  masteryScore: number;
  sourcePages: number[];
}

interface StoredCornell {
  id: string;
  documentId: string;
  cues: CornellCue[];
  notes: CornellNoteSection[];
  summary: string;
  updatedAt: string;
}

interface StoredStudyTricks extends GeneratedStudyTricks {
  id: string;
  documentId: string;
  updatedAt: string;
}

interface StoredFlashcard {
  id: string;
  documentId: string;
  topicId: string | null;
  front: string;
  back: string;
  pageNumber: number;
  repetitions: number;
  interval: number;
  easeFactor: number;
  nextReviewDate: string;
  lastReviewedAt: string | null;
  totalReviews: number;
  correctReviews: number;
}

interface StoredExamQuestion {
  id: string;
  examAttemptId: string;
  documentId: string;
  topicId: string | null;
  orderIndex: number;
  type: "mcq" | "short_answer";
  difficulty: Difficulty;
  prompt: string;
  options: string[] | null;
  correctAnswer: string;
  rubric: string | null;
  explanation: string;
  pageNumber: number;
  userAnswer: string | null;
  isFlagged: boolean;
  isCorrect: boolean | null;
  aiFeedback: string | null;
  score: number | null;
}

interface StoredExamAttempt {
  id: string;
  title: string;
  mode: "timed" | "adaptive";
  scopeMode: ExamScopeMode;
  slideStart: number | null;
  slideEnd: number | null;
  documentIds: string[];
  focusTopicId: string | null;
  questionCount: number;
  durationSeconds: number;
  remainingSeconds: number | null;
  status: "in_progress" | "completed";
  scorePercent: number | null;
  correctCount: number;
  currentDifficulty: Difficulty;
  startedAt: string;
  completedAt: string | null;
}

interface StoredChatMessage {
  id: string;
  documentId: string;
  role: "user" | "assistant";
  content: string;
  citedPages: number[];
  createdAt: string;
}

interface LibraryJSON {
  documents: StoredDocument[];
  topics: StoredTopic[];
  cornells: StoredCornell[];
  flashcards: StoredFlashcard[];
}

interface UserOverlay {
  deletedDocIds: string[];
  renamedDocs: Record<string, string>;
  addedDocuments: StoredDocument[];
  addedPages: StoredPage[];
  addedTopics: StoredTopic[];
  topicMastery: Record<string, number>;
  cornellOverrides: Record<string, StoredCornell>;
  tricksOverrides: Record<string, StoredStudyTricks>;
  addedFlashcards: StoredFlashcard[];
  updatedFlashcards: Record<string, StoredFlashcard>;
  deletedFlashcardIds: string[];
  exams: StoredExamAttempt[];
  examQuestions: StoredExamQuestion[];
  chats: StoredChatMessage[];
  clearedChatDocIds: string[];
}

function emptyOverlay(): UserOverlay {
  return {
    deletedDocIds: [],
    renamedDocs: {},
    addedDocuments: [],
    addedPages: [],
    addedTopics: [],
    topicMastery: {},
    cornellOverrides: {},
    tricksOverrides: {},
    addedFlashcards: [],
    updatedFlashcards: {},
    deletedFlashcardIds: [],
    exams: [],
    examQuestions: [],
    chats: [],
    clearedChatDocIds: [],
  };
}

let cachedLibrary: LibraryJSON | null = null;
let libraryPromise: Promise<LibraryJSON> | null = null;
const cachedSubjectPages: Record<string, Record<string, StoredPage[]>> = {};
const subjectPagesPromises: Record<string, Promise<Record<string, StoredPage[]>>> = {};
const cachedSubjectQuestions: Record<string, SubjectQuestionBank> = {};
const subjectQuestionsPromises: Record<string, Promise<SubjectQuestionBank>> = {};
let memoryOverlay: UserOverlay | null = null;

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

async function ensureLibraryLoaded(): Promise<LibraryJSON> {
  if (cachedLibrary) return cachedLibrary;
  if (!libraryPromise) {
    libraryPromise = window
      .fetch(`${BASE_PATH}/data/library.json`)
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load study library.");
        return res.json() as Promise<LibraryJSON>;
      })
      .then((data) => {
        cachedLibrary = data;
        return data;
      })
      .catch((err) => {
        libraryPromise = null;
        throw err;
      });
  }
  return libraryPromise;
}

async function ensureSubjectPagesLoaded(
  subject: string | undefined
): Promise<Record<string, StoredPage[]>> {
  if (!subject) return {};
  if (cachedSubjectPages[subject]) return cachedSubjectPages[subject];
  if (!subjectPagesPromises[subject]) {
    subjectPagesPromises[subject] = window
      .fetch(`${BASE_PATH}/data/pages/${encodeURIComponent(subject)}.json`)
      .then((res) => {
        if (!res.ok) return {};
        return res.json() as Promise<Record<string, StoredPage[]>>;
      })
      .then((data) => {
        cachedSubjectPages[subject] = data;
        return data;
      })
      .catch(() => {
        delete subjectPagesPromises[subject];
        return {};
      });
  }
  return subjectPagesPromises[subject];
}

async function ensureSubjectQuestionsLoaded(
  subject: string | undefined
): Promise<SubjectQuestionBank> {
  if (!subject || subject === "Custom") return {};
  if (cachedSubjectQuestions[subject]) return cachedSubjectQuestions[subject];
  if (!subjectQuestionsPromises[subject]) {
    subjectQuestionsPromises[subject] = window
      .fetch(`${BASE_PATH}/data/questions/${encodeURIComponent(subject)}.json`)
      .then((res) => {
        if (!res.ok) return {};
        return res.json() as Promise<SubjectQuestionBank>;
      })
      .then((data) => {
        cachedSubjectQuestions[subject] = data;
        return data;
      })
      .catch(() => {
        delete subjectQuestionsPromises[subject];
        return {};
      });
  }
  return subjectQuestionsPromises[subject];
}

function loadOverlay(): UserOverlay {
  if (memoryOverlay) return memoryOverlay;
  if (typeof window === "undefined") {
    memoryOverlay = emptyOverlay();
    return memoryOverlay;
  }
  try {
    const raw = window.localStorage.getItem(OVERLAY_KEY);
    if (raw) {
      memoryOverlay = { ...emptyOverlay(), ...(JSON.parse(raw) as Partial<UserOverlay>) };
      return memoryOverlay;
    }
  } catch {
    // ignore storage errors
  }
  memoryOverlay = emptyOverlay();
  return memoryOverlay;
}

function saveOverlay(ov: UserOverlay): void {
  memoryOverlay = ov;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(OVERLAY_KEY, JSON.stringify(ov));
    } catch {
      window.dispatchEvent(new Event("study-storage-full"));
    }
  }
}

function getAllDocuments(lib: LibraryJSON, ov: UserOverlay): StoredDocument[] {
  const deleted = new Set(ov.deletedDocIds);
  const merged: StoredDocument[] = [];
  for (const d of ov.addedDocuments) {
    if (!deleted.has(d.id)) {
      merged.push({ ...d, title: ov.renamedDocs[d.id] ?? d.title });
    }
  }
  for (const d of lib.documents) {
    if (!deleted.has(d.id)) {
      merged.push({ ...d, title: ov.renamedDocs[d.id] ?? d.title });
    }
  }
  return merged;
}

function getAllTopics(lib: LibraryJSON, ov: UserOverlay, docId?: string): StoredTopic[] {
  const deletedDocs = new Set(ov.deletedDocIds);
  return [...lib.topics, ...ov.addedTopics]
    .filter((t) => !deletedDocs.has(t.documentId))
    .filter((t) => !docId || t.documentId === docId)
    .map((t) => ({
      ...t,
      masteryScore: ov.topicMastery[t.id] ?? t.masteryScore,
    }));
}

function getAllFlashcards(lib: LibraryJSON, ov: UserOverlay, docId?: string): StoredFlashcard[] {
  const deletedDocs = new Set(ov.deletedDocIds);
  const deletedCards = new Set(ov.deletedFlashcardIds);
  return [...lib.flashcards, ...ov.addedFlashcards]
    .filter((c) => !deletedDocs.has(c.documentId) && !deletedCards.has(c.id))
    .filter((c) => !docId || c.documentId === docId)
    .map((c) => ov.updatedFlashcards[c.id] ?? c);
}

async function getPagesForDoc(
  lib: LibraryJSON,
  ov: UserOverlay,
  docId: string
): Promise<StoredPage[]> {
  const userPages = ov.addedPages
    .filter((p) => p.documentId === docId)
    .sort((a, b) => a.pageNumber - b.pageNumber);
  if (userPages.length > 0) return userPages;

  const doc = lib.documents.find((d) => d.id === docId);
  if (!doc?.subject) return [];
  const subjMap = await ensureSubjectPagesLoaded(doc.subject);
  return (subjMap[docId] ?? []).sort((a, b) => a.pageNumber - b.pageNumber);
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/**
 * Browser-side PDF.js parser handling compressed/FlateDecode PDFs with 100% page indexing.
 */
async function parsePdfInBrowser(file: File): Promise<IndexedPage[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = `${BASE_PATH}/pdf.worker.min.mjs`;

  const buffer = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjs.getDocument({ data: buffer, useSystemFonts: true });
  const pdfDoc = await loadingTask.promise;
  const pages: IndexedPage[] = [];

  for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const textContent = await page.getTextContent();
    let lastY: number | undefined;
    let text = "";

    for (const rawItem of textContent.items) {
      if (!("str" in rawItem)) continue;
      const str = rawItem.str ?? "";
      const currentY = rawItem.transform?.[5];
      if (lastY !== undefined && currentY !== undefined && Math.abs(currentY - lastY) > 2) {
        text += "\n";
      } else if (text && str && !text.endsWith(" ") && !text.endsWith("\n")) {
        text += " ";
      }
      text += str;
      lastY = currentY;
    }

    const cleaned = text.replace(/\n{3,}/g, "\n\n").trim();
    const content = cleaned || `[Visual / Scanned Page ${pageNum} — no extractable text]`;
    pages.push({
      pageNumber: pageNum,
      content,
      wordCount: countWords(content),
    });
  }

  return pages;
}

async function parseUploadedFileInBrowser(file: File): Promise<{
  pages: IndexedPage[];
  sourceType: SourceKind;
}> {
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  if (ext === "txt" || ext === "md") {
    const text = await file.text();
    return { pages: splitRawTextIntoPages(text), sourceType: "text" };
  }
  if (ext === "pptx") {
    const buf = await file.arrayBuffer();
    const pages = await parsePptxData(buf);
    return { pages, sourceType: "pptx" };
  }
  if (ext === "pdf") {
    const pages = await parsePdfInBrowser(file);
    return { pages, sourceType: "pdf" };
  }
  throw new Error(`Unsupported file type ".${ext}". Please upload .pdf, .pptx, .txt, or .md.`);
}

function recalcTopic(lib: LibraryJSON, ov: UserOverlay, topicId: string | null) {
  if (!topicId) return;
  const completedExamIds = new Set(
    ov.exams.filter((e) => e.status === "completed").map((e) => e.id)
  );
  const qs = ov.examQuestions.filter(
    (q) => q.topicId === topicId && completedExamIds.has(q.examAttemptId) && q.score !== null
  );
  const quizCorrect = qs.reduce((s, q) => s + (q.score ?? 0), 0);
  const fcs = getAllFlashcards(lib, ov).filter((f) => f.topicId === topicId);
  const { retention, hasReviews } = computeRetentionScore(fcs);
  ov.topicMastery[topicId] = calculateTopicMastery({
    quizCorrect,
    quizTotal: qs.length,
    flashcardRetention: retention,
    hasFlashcardReviews: hasReviews,
  });
}

function gradeShort(
  userAnswer: string,
  correctAnswer: string,
  rubric: string | null,
  pageNumber: number,
  sourceType?: SourceKind
) {
  const ans = userAnswer.trim();
  const cite = formatCitation(pageNumber, sourceType);
  if (!ans) {
    return {
      score: 0,
      isCorrect: false,
      feedback: `No answer provided. Expected key concept: ${correctAnswer} ${cite}`,
    };
  }
  const expected = Array.from(new Set([...tokenize(correctAnswer), ...tokenize(rubric ?? "")]));
  const student = new Set(tokenize(ans));
  const matched: string[] = [];
  const missed: string[] = [];
  for (const t of expected) {
    const hit =
      student.has(t) ||
      (t.length >= 4 && Array.from(student).some((st) => st.startsWith(t) || t.startsWith(st)));
    if (hit) matched.push(t);
    else missed.push(t);
  }
  const overlap = expected.length > 0 ? matched.length / expected.length : 0.5;
  const bonus = ans.split(/\s+/).length >= 8 ? 0.1 : 0;
  const score = Number(Math.min(1, overlap * 1.15 + bonus).toFixed(2));
  const isCorrect = score >= 0.65;
  return {
    score,
    isCorrect,
    feedback: isCorrect
      ? `Strong answer (${Math.round(score * 100)}%). Covered key concepts (${matched
          .slice(0, 4)
          .join(", ")}) matching the source ${cite}.`
      : `Partial/needs review (${Math.round(score * 100)}%). ${
          matched.length ? `Mentioned: ${matched.slice(0, 3).join(", ")}. ` : ""
        }Include: ${missed.slice(0, 4).join(", ")} ${cite}.`,
  };
}

function toDayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
    d.getUTCDate()
  ).padStart(2, "0")}`;
}

function computeStreak(dates: string[]): number {
  if (!dates.length) return 0;
  const active = new Set(dates.map(toDayKey));
  const now = new Date();
  let cursor = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (!active.has(toDayKey(cursor.toISOString()))) {
    cursor = new Date(cursor.getTime() - 86_400_000);
    if (!active.has(toDayKey(cursor.toISOString()))) return 0;
  }
  let streak = 0;
  while (active.has(toDayKey(cursor.toISOString()))) {
    streak += 1;
    cursor = new Date(cursor.getTime() - 86_400_000);
  }
  return streak;
}

function enrichCard(lib: LibraryJSON, ov: UserOverlay, c: StoredFlashcard) {
  const topic = getAllTopics(lib, ov, c.documentId).find((t) => t.id === c.topicId);
  const doc = getAllDocuments(lib, ov).find((d) => d.id === c.documentId);
  return {
    ...c,
    isDue: isCardDue(c.nextReviewDate),
    topic: topic ? { id: topic.id, name: topic.name } : null,
    document: { id: c.documentId, title: doc?.title ?? "", pageCount: doc?.pageCount ?? 1 },
  };
}

function formatExamOut(
  lib: LibraryJSON,
  ov: UserOverlay,
  exam: StoredExamAttempt,
  includeQuestions = true
) {
  const reveal = exam.status === "completed";
  const allDocs = getAllDocuments(lib, ov);
  const allTopics = getAllTopics(lib, ov);
  const qs = ov.examQuestions
    .filter((q) => q.examAttemptId === exam.id)
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .map((q) => {
      const topic = allTopics.find((t) => t.id === q.topicId);
      const doc = allDocs.find((d) => d.id === q.documentId);
      const showDetail = reveal || (exam.mode === "adaptive" && q.isCorrect !== null);
      return {
        id: q.id,
        documentId: q.documentId,
        documentTitle: doc?.title ?? "Document",
        topicId: q.topicId,
        topicName: topic?.name ?? "General",
        orderIndex: q.orderIndex,
        type: q.type,
        difficulty: q.difficulty,
        prompt: q.prompt,
        options: q.options,
        pageNumber: q.pageNumber,
        userAnswer: q.userAnswer,
        isFlagged: q.isFlagged,
        isCorrect: q.isCorrect,
        score: q.score,
        aiFeedback: showDetail ? q.aiFeedback : null,
        correctAnswer: showDetail ? q.correctAnswer : null,
        rubric: showDetail ? q.rubric : null,
        explanation: showDetail ? q.explanation : null,
      };
    });

  return {
    ...exam,
    documentTitles: exam.documentIds
      .map((id) => allDocs.find((d) => d.id === id)?.title)
      .filter((t): t is string => Boolean(t)),
    ...(includeQuestions ? { questions: qs } : {}),
  };
}

function createCardsForDoc(
  docId: string,
  title: string,
  pages: IndexedPage[],
  topics: StoredTopic[],
  count: number,
  sourceType: SourceKind
): StoredFlashcard[] {
  const out: StoredFlashcard[] = [];
  const pool = topics.length
    ? topics
    : [{ id: null as string | null, name: title, sourcePages: [1] }];
  const unitLabel = sourceType === "pptx" ? "Slide" : "page";

  for (let i = 0; i < count; i++) {
    const t = pool[i % pool.length];
    const pNum =
      t.sourcePages[i % t.sourcePages.length] ??
      pages[i % pages.length]?.pageNumber ??
      1;
    const page = pages.find((p) => p.pageNumber === pNum) ?? pages[0];
    if (!page) break;
    const lines = extractAllSlideLines(page.content).filter((l) => l.length >= 20);
    const chosen =
      lines[Math.floor(i / pool.length) % Math.max(1, lines.length)] ??
      page.content.slice(0, 180);
    const heading = deriveSlideHeading(page.content, page.pageNumber);
    const cite = formatCitation(page.pageNumber, sourceType);

    out.push({
      id: uid("fc"),
      documentId: docId,
      topicId: t.id,
      front:
        i % 2 === 0
          ? `Key Concept (${heading}): Explain the main idea from ${unitLabel} ${page.pageNumber}.`
          : `Summarize a key exam takeaway about ${t.name}.`,
      back: `${chosen} ${cite}`,
      pageNumber: page.pageNumber,
      repetitions: 0,
      interval: 0,
      easeFactor: 2.5,
      nextReviewDate: new Date().toISOString(),
      lastReviewedAt: null,
      totalReviews: 0,
      correctReviews: 0,
    });
  }
  return out;
}

export async function handleStaticApiRequest(
  input: string,
  init?: RequestInit
): Promise<Response> {
  const lib = await ensureLibraryLoaded();
  const ov = loadOverlay();
  const method = (init?.method ?? "GET").toUpperCase();
  const url = new URL(input, "http://localhost");
  const path = url.pathname.replace(/\/+$/, "");

  const parseJsonBody = () => {
    if (!init?.body || typeof init.body !== "string") return {};
    try {
      return JSON.parse(init.body) as Record<string, unknown>;
    } catch {
      return {};
    }
  };

  try {
    // /api/documents
    if (path === "/api/documents") {
      if (method === "GET") {
        const now = new Date();
        const docs = getAllDocuments(lib, ov).map((d) => {
          const dTopics = getAllTopics(lib, ov, d.id);
          const dCards = getAllFlashcards(lib, ov, d.id);
          return {
            ...d,
            topicCount: dTopics.length,
            flashcardCount: dCards.length,
            dueFlashcardCount: dCards.filter((f) => isCardDue(f.nextReviewDate, now)).length,
            hasCornellNote:
              Boolean(ov.cornellOverrides[d.id]) ||
              lib.cornells.some((c) => c.documentId === d.id),
            topics: dTopics.map((t) => ({
              id: t.id,
              name: t.name,
              masteryScore: t.masteryScore,
            })),
          };
        });
        return jsonResponse({ documents: docs });
      }

      if (method === "POST") {
        let title = "Pasted Lecture Notes";
        let fileName: string | null = null;
        let sourceType: SourceKind = "text";
        let pages: IndexedPage[] = [];

        if (init?.body instanceof FormData) {
          const file = init.body.get("file");
          const titleField = init.body.get("title");
          if (typeof titleField === "string" && titleField.trim()) title = titleField.trim();
          if (file instanceof File && file.size > 0) {
            fileName = file.name;
            if (!titleField || !String(titleField).trim()) {
              title = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
            }
            const parsed = await parseUploadedFileInBrowser(file);
            pages = parsed.pages;
            sourceType = parsed.sourceType;
          }
        } else {
          const body = parseJsonBody();
          title = String(body.title ?? title).trim() || "Pasted Lecture Notes";
          pages = splitRawTextIntoPages(String(body.rawText ?? ""));
        }

        if (!pages.length) return jsonResponse({ error: "No readable text extracted." }, 400);

        const docId = uid("doc");
        const now = new Date().toISOString();
        const wordCount = pages.reduce((s, p) => s + p.wordCount, 0);
        const doc: StoredDocument = {
          id: docId,
          subject: "Custom",
          title,
          fileName,
          sourceType,
          pageCount: pages.length,
          wordCount,
          createdAt: now,
          updatedAt: now,
        };
        ov.addedDocuments.unshift(doc);
        for (const p of pages) {
          ov.addedPages.push({
            id: uid("pg"),
            documentId: docId,
            pageNumber: p.pageNumber,
            content: p.content,
            wordCount: p.wordCount,
          });
        }

        // Topics spanning content slides (skipping cover/objectives/bio slides)
        const contentPages = pages.filter((p) => !isNonTestableSlide(p));
        const topicPool = contentPages.length > 0 ? contentPages : pages;
        const targetTopics = Math.min(
          7,
          Math.max(topicPool.length >= 5 ? 5 : topicPool.length, Math.min(6, topicPool.length))
        );
        const stride = topicPool.length / Math.max(1, targetTopics);
        const newTopics: StoredTopic[] = [];
        const seenNames = new Set<string>();
        for (let i = 0; i < targetTopics; i++) {
          const startIdx = Math.floor(i * stride);
          const endIdx = Math.min(topicPool.length - 1, Math.max(startIdx, Math.floor((i + 1) * stride) - 1));
          const rep = topicPool[startIdx];
          let name = deriveSlideHeading(rep.content, rep.pageNumber).slice(0, 56).trim();
          if (seenNames.has(name.toLowerCase())) {
            name = `${name} (${rep.pageNumber})`;
          }
          seenNames.add(name.toLowerCase());
          const firstFact = extractTestableFacts(rep)[0];
          const firstLine = extractAllSlideLines(rep.content).find((l) => l !== name);
          newTopics.push({
            id: uid("topic"),
            documentId: docId,
            name,
            description:
              firstFact?.text?.slice(0, 150) ||
              (firstLine
                ? firstLine.slice(0, 150)
                : `Core ideas from ${sourceType === "pptx" ? "Slide" : "page"} ${rep.pageNumber}.`),
            masteryScore: 0,
            sourcePages: topicPool.slice(startIdx, endIdx + 1).map((p) => p.pageNumber),
          });
        }
        ov.addedTopics.push(...newTopics);

        // 100% slide-grounded Cornell Notes + Study Tricks
        const complete = buildCompleteSlideNotes(title, pages, sourceType);
        ov.cornellOverrides[docId] = {
          id: uid("cornell"),
          documentId: docId,
          ...complete,
          updatedAt: now,
        };
        const tricks = buildStudyTricks(title, pages, sourceType);
        ov.tricksOverrides[docId] = {
          id: uid("tricks"),
          documentId: docId,
          ...tricks,
          updatedAt: now,
        };

        const cards = createCardsForDoc(
          docId,
          title,
          pages,
          newTopics,
          Math.min(12, Math.max(6, newTopics.length * 2)),
          sourceType
        );
        ov.addedFlashcards.push(...cards);
        saveOverlay(ov);

        return jsonResponse(
          {
            document: {
              ...doc,
              topicCount: newTopics.length,
              flashcardCount: cards.length,
              dueFlashcardCount: cards.length,
              hasCornellNote: true,
              topics: newTopics.map((t) => ({ id: t.id, name: t.name, masteryScore: 0 })),
            },
          },
          201
        );
      }
    }

    // /api/documents/[id]/cornell (100% slide coverage built dynamically from full pages)
    const cornellMatch = path.match(/^\/api\/documents\/([^/]+)\/cornell$/);
    if (cornellMatch) {
      const docId = cornellMatch[1];
      const doc = getAllDocuments(lib, ov).find((d) => d.id === docId);
      if (!doc) return jsonResponse({ error: "Document not found." }, 404);

      if (method === "GET") {
        if (ov.cornellOverrides[docId]) {
          return jsonResponse({ cornellNote: ov.cornellOverrides[docId] });
        }
        const pages = await getPagesForDoc(lib, ov, docId);
        if (pages.length > 0) {
          const generated = buildCompleteSlideNotes(doc.title, pages, doc.sourceType);
          const note: StoredCornell = {
            id: `cornell-${docId}`,
            documentId: docId,
            ...generated,
            updatedAt: doc.updatedAt,
          };
          return jsonResponse({ cornellNote: note });
        }
        const fallback = lib.cornells.find((c) => c.documentId === docId) ?? null;
        return jsonResponse({ cornellNote: fallback });
      }
      if (method === "POST") {
        const pages = await getPagesForDoc(lib, ov, docId);
        const generated = buildCompleteSlideNotes(doc.title, pages, doc.sourceType);
        const saved: StoredCornell = {
          id: uid("cornell"),
          documentId: docId,
          ...generated,
          updatedAt: new Date().toISOString(),
        };
        ov.cornellOverrides[docId] = saved;
        saveOverlay(ov);
        return jsonResponse({ cornellNote: saved });
      }
      if (method === "PUT") {
        const body = parseJsonBody();
        const existing =
          ov.cornellOverrides[docId] ?? lib.cornells.find((c) => c.documentId === docId);
        const updated: StoredCornell = {
          id: existing?.id ?? uid("cornell"),
          documentId: docId,
          cues: (body.cues as CornellCue[]) ?? [],
          notes: (body.notes as CornellNoteSection[]) ?? [],
          summary: String(body.summary ?? ""),
          updatedAt: new Date().toISOString(),
        };
        ov.cornellOverrides[docId] = updated;
        saveOverlay(ov);
        return jsonResponse({ cornellNote: updated });
      }
    }

    // /api/documents/[id]/tricks
    const tricksMatch = path.match(/^\/api\/documents\/([^/]+)\/tricks$/);
    if (tricksMatch) {
      const docId = tricksMatch[1];
      const doc = getAllDocuments(lib, ov).find((d) => d.id === docId);
      if (!doc) return jsonResponse({ error: "Document not found." }, 404);

      if (method === "GET") {
        if (ov.tricksOverrides[docId]) {
          return jsonResponse({ studyTricks: ov.tricksOverrides[docId] });
        }
        const pages = await getPagesForDoc(lib, ov, docId);
        const generated = buildStudyTricks(doc.title, pages, doc.sourceType);
        return jsonResponse({
          studyTricks: {
            id: `tricks-${docId}`,
            documentId: docId,
            ...generated,
            updatedAt: doc.updatedAt,
          },
        });
      }
      if (method === "POST") {
        const pages = await getPagesForDoc(lib, ov, docId);
        const generated = buildStudyTricks(doc.title, pages, doc.sourceType);
        const saved: StoredStudyTricks = {
          id: uid("tricks"),
          documentId: docId,
          ...generated,
          updatedAt: new Date().toISOString(),
        };
        ov.tricksOverrides[docId] = saved;
        saveOverlay(ov);
        return jsonResponse({ studyTricks: saved });
      }
      if (method === "PUT") {
        const body = parseJsonBody();
        const saved: StoredStudyTricks = {
          id: ov.tricksOverrides[docId]?.id ?? uid("tricks"),
          documentId: docId,
          acronyms: (body.acronyms as GeneratedStudyTricks["acronyms"]) ?? [],
          studyPlan: (body.studyPlan as GeneratedStudyTricks["studyPlan"]) ?? {
            recommendedOrder: [],
            activeRecallSteps: [],
            spacedRepetitionTip: "",
            examTraps: [],
          },
          memoryHooks: (body.memoryHooks as GeneratedStudyTricks["memoryHooks"]) ?? [],
          updatedAt: new Date().toISOString(),
        };
        ov.tricksOverrides[docId] = saved;
        saveOverlay(ov);
        return jsonResponse({ studyTricks: saved });
      }
    }

    // /api/documents/[id]
    const docMatch = path.match(/^\/api\/documents\/([^/]+)$/);
    if (docMatch) {
      const id = docMatch[1];
      const doc = getAllDocuments(lib, ov).find((d) => d.id === id);
      if (!doc) return jsonResponse({ error: "Document not found." }, 404);
      if (method === "GET") {
        const pages = await getPagesForDoc(lib, ov, id);
        return jsonResponse({
          document: {
            ...doc,
            pages,
            topics: getAllTopics(lib, ov, id).sort((a, b) => a.masteryScore - b.masteryScore),
            hasCornellNote:
              Boolean(ov.cornellOverrides[id]) || lib.cornells.some((c) => c.documentId === id),
            flashcardCount: getAllFlashcards(lib, ov, id).length,
            chatCount: ov.chats.filter((c) => c.documentId === id).length,
          },
        });
      }
      if (method === "PATCH") {
        const body = parseJsonBody();
        const nextTitle = String(body.title ?? doc.title).trim() || doc.title;
        ov.renamedDocs[id] = nextTitle;
        saveOverlay(ov);
        return jsonResponse({ document: { ...doc, title: nextTitle } });
      }
      if (method === "DELETE") {
        if (!ov.deletedDocIds.includes(id)) ov.deletedDocIds.push(id);
        ov.addedDocuments = ov.addedDocuments.filter((d) => d.id !== id);
        ov.addedPages = ov.addedPages.filter((p) => p.documentId !== id);
        delete ov.cornellOverrides[id];
        delete ov.tricksOverrides[id];
        saveOverlay(ov);
        return jsonResponse({ deleted: true, id });
      }
    }

    // /api/flashcards/[id]/review
    const reviewMatch = path.match(/^\/api\/flashcards\/([^/]+)\/review$/);
    if (reviewMatch && method === "POST") {
      const cardId = reviewMatch[1];
      const orig = getAllFlashcards(lib, ov).find((f) => f.id === cardId);
      if (!orig) return jsonResponse({ error: "Flashcard not found." }, 404);
      const body = parseJsonBody();
      const rating = String(body.rating ?? "good") as ReviewRating;
      const now = new Date();
      const sm2 = calculateSM2(
        { repetitions: orig.repetitions, interval: orig.interval, easeFactor: orig.easeFactor },
        rating,
        now
      );
      const updated: StoredFlashcard = {
        ...orig,
        repetitions: sm2.repetitions,
        interval: sm2.interval,
        easeFactor: sm2.easeFactor,
        nextReviewDate: sm2.nextReviewDate.toISOString(),
        lastReviewedAt: now.toISOString(),
        totalReviews: orig.totalReviews + 1,
        correctReviews: orig.correctReviews + (sm2.quality >= 3 ? 1 : 0),
      };
      ov.updatedFlashcards[cardId] = updated;
      recalcTopic(lib, ov, updated.topicId);
      saveOverlay(ov);
      return jsonResponse({ flashcard: enrichCard(lib, ov, updated), sm2 });
    }

    // /api/flashcards/[id]
    const fcMatch = path.match(/^\/api\/flashcards\/([^/]+)$/);
    if (fcMatch) {
      const cardId = fcMatch[1];
      const orig = getAllFlashcards(lib, ov).find((f) => f.id === cardId);
      if (!orig) return jsonResponse({ error: "Flashcard not found." }, 404);
      if (method === "PATCH") {
        const body = parseJsonBody();
        const updated: StoredFlashcard = {
          ...orig,
          ...(body.front !== undefined ? { front: String(body.front).trim() } : {}),
          ...(body.back !== undefined ? { back: String(body.back).trim() } : {}),
          ...(body.topicId !== undefined
            ? { topicId: body.topicId ? String(body.topicId) : null }
            : {}),
          ...(body.pageNumber !== undefined
            ? { pageNumber: Math.max(1, Number(body.pageNumber) || 1) }
            : {}),
        };
        ov.updatedFlashcards[cardId] = updated;
        saveOverlay(ov);
        return jsonResponse({ flashcard: enrichCard(lib, ov, updated) });
      }
      if (method === "DELETE") {
        if (!ov.deletedFlashcardIds.includes(cardId)) ov.deletedFlashcardIds.push(cardId);
        delete ov.updatedFlashcards[cardId];
        saveOverlay(ov);
        return jsonResponse({ deleted: true, id: cardId });
      }
    }

    // /api/flashcards
    if (path === "/api/flashcards") {
      if (method === "GET") {
        const docId = url.searchParams.get("documentId") || undefined;
        const topicId = url.searchParams.get("topicId") || undefined;
        const dueOnly = url.searchParams.get("dueOnly") === "true";
        const list = getAllFlashcards(lib, ov, docId)
          .filter((f) => !topicId || f.topicId === topicId)
          .filter((f) => !dueOnly || isCardDue(f.nextReviewDate))
          .sort((a, b) => a.nextReviewDate.localeCompare(b.nextReviewDate))
          .map((f) => enrichCard(lib, ov, f));
        return jsonResponse({ flashcards: list });
      }
      if (method === "POST") {
        const body = parseJsonBody();
        const docId = String(body.documentId ?? "");
        const doc = getAllDocuments(lib, ov).find((d) => d.id === docId);
        if (!doc) return jsonResponse({ error: "Document not found." }, 404);
        if (body.action === "generate") {
          const pages = await getPagesForDoc(lib, ov, docId);
          const topics = getAllTopics(lib, ov, docId);
          const created = createCardsForDoc(
            docId,
            doc.title,
            pages,
            topics,
            Number(body.count ?? 6),
            doc.sourceType
          );
          ov.addedFlashcards.push(...created);
          saveOverlay(ov);
          return jsonResponse(
            {
              flashcards: created.map((c) => enrichCard(lib, ov, c)),
              generatedCount: created.length,
            },
            201
          );
        }
        const created: StoredFlashcard = {
          id: uid("fc"),
          documentId: docId,
          topicId: body.topicId ? String(body.topicId) : null,
          front: String(body.front ?? "").trim(),
          back: String(body.back ?? "").trim(),
          pageNumber: Math.min(doc.pageCount, Math.max(1, Number(body.pageNumber ?? 1))),
          repetitions: 0,
          interval: 0,
          easeFactor: 2.5,
          nextReviewDate: new Date().toISOString(),
          lastReviewedAt: null,
          totalReviews: 0,
          correctReviews: 0,
        };
        ov.addedFlashcards.push(created);
        saveOverlay(ov);
        return jsonResponse({ flashcard: enrichCard(lib, ov, created) }, 201);
      }
    }

    // /api/exams/[id]/submit
    const submitMatch = path.match(/^\/api\/exams\/([^/]+)\/submit$/);
    if (submitMatch && method === "POST") {
      const exam = ov.exams.find((e) => e.id === submitMatch[1]);
      if (!exam) return jsonResponse({ error: "Exam not found." }, 404);
      const body = parseJsonBody();
      const answers = (body.answers as Record<string, string>) ?? {};
      const flaggedSet = new Set((body.flaggedIds as string[]) ?? []);
      const allDocs = getAllDocuments(lib, ov);
      const qs = ov.examQuestions
        .filter((q) => q.examAttemptId === exam.id)
        .sort((a, b) => a.orderIndex - b.orderIndex);
      let totalScore = 0;
      let correctCount = 0;
      const outcomes: boolean[] = [];
      let runningDiff: Difficulty = exam.currentDifficulty;
      const touchedTopics = new Set<string>();

      for (const q of qs) {
        const doc = allDocs.find((d) => d.id === q.documentId);
        const st: SourceKind = doc?.sourceType ?? "pdf";
        const ua = (answers[q.id] ?? q.userAnswer ?? "").trim();
        q.userAnswer = ua;
        if (flaggedSet.size) q.isFlagged = flaggedSet.has(q.id);
        if (q.type === "mcq") {
          q.isCorrect = ua.length > 0 && ua.toLowerCase() === q.correctAnswer.trim().toLowerCase();
          q.score = q.isCorrect ? 1 : 0;
          q.aiFeedback = q.isCorrect
            ? `Correct! ${q.explanation}`
            : `Incorrect. Correct answer: "${q.correctAnswer}". ${q.explanation}`;
        } else {
          const g = gradeShort(ua, q.correctAnswer, q.rubric, q.pageNumber, st);
          q.isCorrect = g.isCorrect;
          q.score = g.score;
          q.aiFeedback = g.feedback;
        }
        outcomes.push(Boolean(q.isCorrect));
        runningDiff = stepDifficulty(runningDiff, outcomes);
        totalScore += q.score ?? 0;
        if (q.isCorrect) correctCount += 1;
        if (q.topicId) touchedTopics.add(q.topicId);
      }
      exam.status = "completed";
      exam.scorePercent = qs.length ? Number(((totalScore / qs.length) * 100).toFixed(1)) : 0;
      exam.correctCount = correctCount;
      exam.currentDifficulty = runningDiff;
      exam.remainingSeconds = Number(body.remainingSeconds ?? exam.remainingSeconds ?? 0);
      exam.completedAt = new Date().toISOString();
      touchedTopics.forEach((tid) => recalcTopic(lib, ov, tid));
      saveOverlay(ov);
      return jsonResponse({ exam: formatExamOut(lib, ov, exam, true) });
    }

    // /api/exams/[id]
    const examMatch = path.match(/^\/api\/exams\/([^/]+)$/);
    if (examMatch) {
      const exam = ov.exams.find((e) => e.id === examMatch[1]);
      if (!exam) return jsonResponse({ error: "Exam not found." }, 404);
      if (method === "GET") return jsonResponse({ exam: formatExamOut(lib, ov, exam, true) });
      if (method === "PATCH") {
        const body = parseJsonBody();
        if (body.action === "check_adaptive") {
          const q = ov.examQuestions.find(
            (item) => item.id === body.questionId && item.examAttemptId === exam.id
          );
          if (!q) return jsonResponse({ error: "Question not found." }, 404);
          const doc = getAllDocuments(lib, ov).find((d) => d.id === q.documentId);
          const st: SourceKind = doc?.sourceType ?? "pdf";
          const ans = String(body.answer ?? "");
          q.userAnswer = ans;
          if (q.type === "mcq") {
            q.isCorrect = ans.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase();
            q.score = q.isCorrect ? 1 : 0;
            q.aiFeedback = q.isCorrect
              ? `Correct! ${q.explanation}`
              : `Incorrect. Correct answer: "${q.correctAnswer}". ${q.explanation}`;
          } else {
            const g = gradeShort(ans, q.correctAnswer, q.rubric, q.pageNumber, st);
            q.isCorrect = g.isCorrect;
            q.score = g.score;
            q.aiFeedback = g.feedback;
          }
          const outcomes = ov.examQuestions
            .filter((item) => item.examAttemptId === exam.id && item.isCorrect !== null)
            .sort((a, b) => a.orderIndex - b.orderIndex)
            .map((item) => Boolean(item.isCorrect));
          exam.currentDifficulty = stepDifficulty(exam.currentDifficulty, outcomes);
          saveOverlay(ov);
          return jsonResponse({
            questionId: q.id,
            isCorrect: q.isCorrect,
            score: q.score,
            aiFeedback: q.aiFeedback,
            correctAnswer: q.correctAnswer,
            explanation: q.explanation,
            currentDifficulty: exam.currentDifficulty,
          });
        }
        return jsonResponse({ saved: true });
      }
      if (method === "DELETE") {
        ov.exams = ov.exams.filter((e) => e.id !== exam.id);
        ov.examQuestions = ov.examQuestions.filter((q) => q.examAttemptId !== exam.id);
        saveOverlay(ov);
        return jsonResponse({ deleted: true, id: exam.id });
      }
    }

    // /api/exams
    if (path === "/api/exams") {
      if (method === "GET") {
        const list = [...ov.exams]
          .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
          .map((e) => formatExamOut(lib, ov, e, false));
        return jsonResponse({ exams: list });
      }
      if (method === "POST") {
        const body = parseJsonBody();
        const docIds = (body.documentIds as string[]) ?? [];
        const mode = (body.mode as "timed" | "adaptive") ?? "timed";
        const rawScope = (body.scopeMode as ExamScopeMode) ?? "all_slides";
        const slideStart = body.slideStart ? Number(body.slideStart) : null;
        const slideEnd = body.slideEnd ? Number(body.slideEnd) : null;
        const questionCount = Number(body.questionCount ?? 5);
        const durationMinutes = Number(body.durationMinutes ?? 10);
        const focusTopicId = body.focusTopicId ? String(body.focusTopicId) : null;
        const strictFocus = Boolean(body.strictFocus);

        const selectedDocs = getAllDocuments(lib, ov).filter((d) => docIds.includes(d.id));
        if (selectedDocs.length === 0) {
          return jsonResponse({ error: "Select at least one valid document." }, 404);
        }

        const docPagesCache: Record<string, StoredPage[]> = {};
        const docQuestionsCache: Record<string, CuratedLecturerQuestion[]> = {};
        await Promise.all(
          selectedDocs.map(async (d) => {
            const [pages, subjectBank] = await Promise.all([
              getPagesForDoc(lib, ov, d.id),
              ensureSubjectQuestionsLoaded(d.subject),
            ]);
            docPagesCache[d.id] = pages;
            docQuestionsCache[d.id] = subjectBank[d.id] ?? [];
          })
        );

        const effectiveScope: ExamScopeMode =
          focusTopicId && strictFocus ? "topic_focus" : rawScope;

        const examId = uid("exam");
        const createdQs: StoredExamQuestion[] = [];
        const usedPrompts = new Set<string>();
        const runSeed = Date.now() + Math.floor(Math.random() * 100000);
        const glossaryByDoc: Record<string, ReturnType<typeof extractDeckGlossary>> = {};
        const factsByDoc: Record<string, ReturnType<typeof extractTestableFacts>> = {};

        const getFallbackAssets = (d: StoredDocument) => {
          const dPages = docPagesCache[d.id] ?? [];
          if (!glossaryByDoc[d.id]) {
            glossaryByDoc[d.id] = extractDeckGlossary(dPages);
            factsByDoc[d.id] = dPages
              .filter((p) => !isNonTestableSlide(p))
              .flatMap((p) => extractTestableFacts(p));
          }
          return {
            dPages,
            glossary: glossaryByDoc[d.id],
            allFacts: factsByDoc[d.id],
          };
        };

        const pushSynthesized = (
          doc: StoredDocument,
          topic: StoredTopic | null,
          page: StoredPage
        ) => {
          const { dPages, glossary, allFacts } = getFallbackAssets(doc);
          const st: SourceKind = doc.sourceType;
          const topicName =
            topic?.name ?? `${st === "pptx" ? "Slide" : "Page"} ${page.pageNumber}`;
          const diff: Difficulty =
            topic && topic.masteryScore < 45
              ? "easy"
              : topic && topic.masteryScore >= 75
              ? "hard"
              : "medium";
          const synthesized = synthesizeExamQuestion({
            page,
            allPages: dPages,
            topicName,
            difficulty: diff,
            sourceType: st,
            questionIndex: createdQs.length,
            glossary,
            allFacts,
          });
          usedPrompts.add(synthesized.prompt.trim().toLowerCase());
          createdQs.push({
            id: uid("eq"),
            examAttemptId: examId,
            documentId: doc.id,
            topicId: topic?.id ?? null,
            orderIndex: createdQs.length,
            ...synthesized,
            userAnswer: null,
            isFlagged: false,
            isCorrect: null,
            aiFeedback: null,
            score: null,
          });
        };

        if (effectiveScope === "all_slides" || effectiveScope === "slide_range") {
          const perDocBase = Math.floor(questionCount / selectedDocs.length);
          let rem = questionCount - perDocBase * selectedDocs.length;
          for (let dIdx = 0; dIdx < selectedDocs.length; dIdx++) {
            const d = selectedDocs[dIdx];
            const qCnt = perDocBase + (rem > 0 ? 1 : 0);
            if (rem > 0) rem -= 1;
            const dTopics = getAllTopics(lib, ov, d.id);
            const curatedBank = docQuestionsCache[d.id] ?? [];

            const pickedCurated = selectCuratedQuestions({
              bankForDoc: curatedBank,
              count: qCnt,
              scopeMode: effectiveScope,
              slideStart,
              slideEnd,
              sourceType: d.sourceType,
              seed: runSeed + dIdx * 101,
              excludePrompts: usedPrompts,
            });

            for (const q of pickedCurated) {
              const matchingTopic =
                dTopics.find((t) => t.sourcePages.includes(q.pageNumber)) ?? dTopics[0] ?? null;
              usedPrompts.add(q.prompt.trim().toLowerCase());
              createdQs.push({
                id: uid("eq"),
                examAttemptId: examId,
                documentId: d.id,
                topicId: matchingTopic?.id ?? null,
                orderIndex: createdQs.length,
                type: q.type,
                difficulty: q.difficulty,
                prompt: q.prompt,
                options: q.options,
                correctAnswer: q.correctAnswer,
                rubric: q.rubric,
                explanation: q.explanation,
                pageNumber: q.pageNumber,
                userAnswer: null,
                isFlagged: false,
                isCorrect: null,
                aiFeedback: null,
                score: null,
              });
            }

            const remaining = qCnt - pickedCurated.length;
            if (remaining > 0) {
              const dPages = docPagesCache[d.id] ?? [];
              const coveredPages = new Set(pickedCurated.map((q) => q.pageNumber));
              const uncoveredPool = dPages.filter((p) => !coveredPages.has(p.pageNumber));
              const chosenPages = selectSlidesForExam(
                uncoveredPool.length >= remaining ? uncoveredPool : dPages,
                remaining,
                effectiveScope,
                slideStart,
                slideEnd
              );
              for (const pg of chosenPages) {
                const matchingTopic =
                  dTopics.find((t) => t.sourcePages.includes(pg.pageNumber)) ?? null;
                pushSynthesized(d, matchingTopic, pg as StoredPage);
              }
            }
          }
        } else {
          const topicPool = getAllTopics(lib, ov).filter((t) => docIds.includes(t.documentId));
          const alloc = allocateQuestionsByTopic(
            topicPool.map((t) => ({
              id: t.id,
              name: t.name,
              masteryScore: mode === "adaptive" || focusTopicId ? t.masteryScore : 50,
            })),
            questionCount,
            focusTopicId,
            strictFocus && Boolean(focusTopicId)
          );

          for (let aIdx = 0; aIdx < alloc.length; aIdx++) {
            const a = alloc[aIdx];
            const topic = topicPool.find((t) => t.id === a.topicId);
            if (!topic) continue;
            const doc = selectedDocs.find((d) => d.id === topic.documentId)!;
            const targetDiff: Difficulty =
              topic.masteryScore < 45 ? "easy" : topic.masteryScore >= 75 ? "hard" : "medium";
            const curatedBank = docQuestionsCache[doc.id] ?? [];

            const pickedCurated = selectCuratedQuestions({
              bankForDoc: curatedBank,
              count: a.count,
              scopeMode: "topic_focus",
              allowedPages: topic.sourcePages,
              targetDifficulty: mode === "adaptive" ? targetDiff : undefined,
              sourceType: doc.sourceType,
              seed: runSeed + aIdx * 131,
              excludePrompts: usedPrompts,
            });

            for (const q of pickedCurated) {
              usedPrompts.add(q.prompt.trim().toLowerCase());
              createdQs.push({
                id: uid("eq"),
                examAttemptId: examId,
                documentId: doc.id,
                topicId: topic.id,
                orderIndex: createdQs.length,
                type: q.type,
                difficulty: q.difficulty,
                prompt: q.prompt,
                options: q.options,
                correctAnswer: q.correctAnswer,
                rubric: q.rubric,
                explanation: q.explanation,
                pageNumber: q.pageNumber,
                userAnswer: null,
                isFlagged: false,
                isCorrect: null,
                aiFeedback: null,
                score: null,
              });
            }

            const remaining = a.count - pickedCurated.length;
            if (remaining > 0) {
              const dPages = docPagesCache[doc.id] ?? [];
              const relevant = dPages.filter((p) => topic.sourcePages.includes(p.pageNumber));
              const usePages = relevant.length ? relevant : dPages;
              for (let i = 0; i < remaining; i++) {
                const pg = usePages[i % usePages.length] ?? dPages[0];
                if (pg) pushSynthesized(doc, topic, pg);
              }
            }
          }
        }

        const focusName = focusTopicId
          ? getAllTopics(lib, ov).find((t) => t.id === focusTopicId)?.name
          : undefined;
        const unitLabel = selectedDocs[0]?.sourceType === "pptx" ? "Slides" : "Pages";

        const exam: StoredExamAttempt = {
          id: examId,
          title:
            String(body.title ?? "").trim() ||
            (focusName
              ? `Targeted Drill: ${focusName}`
              : effectiveScope === "slide_range"
              ? `${unitLabel} ${slideStart ?? 1}–${slideEnd ?? selectedDocs[0]?.pageCount ?? 1} Test`
              : mode === "adaptive"
              ? "Adaptive Practice Session"
              : "Timed Mock Exam"),
          mode,
          scopeMode: effectiveScope,
          slideStart: effectiveScope === "slide_range" ? slideStart ?? 1 : null,
          slideEnd:
            effectiveScope === "slide_range"
              ? slideEnd ?? selectedDocs[0]?.pageCount ?? 1
              : null,
          documentIds: docIds,
          focusTopicId,
          questionCount: createdQs.length,
          durationSeconds: durationMinutes * 60,
          remainingSeconds: durationMinutes * 60,
          status: "in_progress",
          scorePercent: null,
          correctCount: 0,
          currentDifficulty: "medium",
          startedAt: new Date().toISOString(),
          completedAt: null,
        };
        ov.exams.push(exam);
        ov.examQuestions.push(...createdQs);
        saveOverlay(ov);
        return jsonResponse({ exam: formatExamOut(lib, ov, exam, true) }, 201);
      }
    }

    // /api/analytics
    if (path === "/api/analytics" && method === "GET") {
      const docId = url.searchParams.get("documentId") || undefined;
      const topics = getAllTopics(lib, ov, docId).sort(
        (a, b) => a.masteryScore - b.masteryScore
      );
      const cards = getAllFlashcards(lib, ov, docId);
      const allCards = getAllFlashcards(lib, ov);
      const completedExams = ov.exams
        .filter((e) => e.status === "completed" && e.scorePercent !== null)
        .filter((e) => !docId || e.documentIds.includes(docId))
        .sort((a, b) => (a.completedAt ?? "").localeCompare(b.completedAt ?? ""));

      const allDocs = getAllDocuments(lib, ov);
      const dueFlashcards = cards.filter((f) => isCardDue(f.nextReviewDate)).length;
      const avg =
        completedExams.length > 0
          ? Number(
              (
                completedExams.reduce((s, e) => s + (e.scorePercent ?? 0), 0) /
                completedExams.length
              ).toFixed(1)
            )
          : null;

      const activityDates: string[] = [
        ...allCards.map((f) => f.lastReviewedAt).filter((x): x is string => Boolean(x)),
        ...ov.exams.map((e) => e.completedAt).filter((x): x is string => Boolean(x)),
      ];

      const graded = ov.examQuestions.filter(q => q.isCorrect !== null);
      const radarData = topics.map((t) => {
        const doc = allDocs.find((d) => d.id === t.documentId);
        const attempts = graded.filter(q => q.topicId === t.id);
        const tCards = cards.filter((f) => f.topicId === t.id);
        return {
          topicId: t.id,
          documentId: t.documentId,
          documentTitle: doc?.title ?? "",
          topic: t.name.length > 18 ? `${t.name.slice(0, 16).trim()}…` : t.name,
          fullName: t.name,
          description: t.description,
          mastery: Math.round(t.masteryScore),
          quizAccuracy: attempts.length ? Math.round(100 * attempts.filter(q => q.isCorrect).length / attempts.length) : null,
          quizAttempts: attempts.length,
          flashcardCount: tCards.length,
          dueCount: tCards.filter((f) => isCardDue(f.nextReviewDate)).length,
          sourcePages: t.sourcePages,
        };
      });

      return jsonResponse({
        kpis: {
          dueFlashcards,
          totalFlashcards: cards.length,
          averageExamScore: avg,
          completedExamsCount: completedExams.length,
          studyStreak: computeStreak(activityDates),
          weakestTopic: radarData.find(t => t.quizAttempts || cards.some(c => c.topicId === t.topicId && c.lastReviewedAt)) ?? null,
        },
        radarData,
        scoreTrend: completedExams.map((e, i) => ({
          index: i + 1,
          id: e.id,
          label: e.completedAt
            ? new Date(e.completedAt).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
              })
            : `Exam ${i + 1}`,
          title: e.title,
          score: Math.round(e.scorePercent ?? 0),
          mode: e.mode,
        })),
        provider: {
          configuredProvider: "demo",
          activeProvider: "Sem 5 Study Hub",
          demoMode: true,
          model: "browser-grounded-engine",
        },
      });
    }

    // /api/tutor
    if (path === "/api/tutor") {
      if (method === "GET") {
        const docId = url.searchParams.get("documentId") ?? "";
        return jsonResponse({
          messages: ov.chats.filter((m) => m.documentId === docId),
          provider: {
            configuredProvider: "demo",
            activeProvider: "demo",
            demoMode: true,
            model: "browser-grounded-engine",
          },
        });
      }
      if (method === "DELETE") {
        const docId = url.searchParams.get("documentId") ?? "";
        ov.chats = ov.chats.filter((m) => m.documentId !== docId);
        if (!ov.clearedChatDocIds.includes(docId)) ov.clearedChatDocIds.push(docId);
        saveOverlay(ov);
        return jsonResponse({ cleared: true });
      }
      if (method === "POST") {
        const body = parseJsonBody();
        const docId = String(body.documentId ?? "");
        const message = String(body.message ?? "").trim();
        const doc = getAllDocuments(lib, ov).find((d) => d.id === docId);
        const pages = await getPagesForDoc(lib, ov, docId);
        if (!doc || !pages.length) return jsonResponse({ error: "Document not found." }, 404);

        const st: SourceKind = doc.sourceType;
        const userMsg: StoredChatMessage = {
          id: uid("msg"),
          documentId: docId,
          role: "user",
          content: message,
          citedPages: [],
          createdAt: new Date().toISOString(),
        };

        const ranked = rankPagesByQuery(pages, message, 4);
        const topScore = ranked[0]?.score ?? 0;
        const topMatches = ranked[0]?.matchedTerms.length ?? 0;
        const notCoveredMsg =
          "This topic is not covered in the uploaded material. Try asking about a concept present in your lecture slides, or upload a document covering that subject.";

        let answer = notCoveredMsg;
        let citedPages: number[] = [];
        let covered = false;

        if (ranked.length > 0 && (topScore >= 0.85 || topMatches >= 1)) {
          const bullets: string[] = [];
          const citedSet = new Set<number>();
          for (const page of ranked.slice(0, 3)) {
            if (page.score < 0.65 && bullets.length > 0) continue;
            const lines = extractAllSlideLines(page.content);
            const termSet = page.matchedTerms.map((t) => t.toLowerCase());
            const scored = lines
              .map((s) => ({
                s,
                hits: termSet.filter((t) => s.toLowerCase().includes(t)).length,
              }))
              .filter((x) => x.hits > 0)
              .sort((a, b) => b.hits - a.hits)
              .slice(0, 2);
            if (!scored.length) continue;
            citedSet.add(page.pageNumber);
            for (const item of scored) {
              bullets.push(`- ${item.s} ${formatCitation(page.pageNumber, st)}`);
            }
          }
          if (bullets.length > 0) {
            citedPages = Array.from(citedSet).sort((a, b) => a - b);
            covered = true;
            answer = `Based on the uploaded lecture material (${citedPages
              .map((p) => formatCitation(p, st))
              .join(", ")}), here is what the document states:\n\n${bullets.join(
              "\n"
            )}\n\nClick any citation pill above to inspect the exact source excerpt.`;
          }
        }

        const assistantMsg: StoredChatMessage = {
          id: uid("msg"),
          documentId: docId,
          role: "assistant",
          content: answer,
          citedPages,
          createdAt: new Date(Date.now() + 200).toISOString(),
        };
        ov.chats.push(userMsg, assistantMsg);
        saveOverlay(ov);
        return jsonResponse({
          userMessage: userMsg,
          assistantMessage: { ...assistantMsg, covered },
          sources: [],
          provider: "demo",
        });
      }
    }

    return jsonResponse({ error: `Unsupported static endpoint: ${method} ${path}` }, 404);
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : "Request failed." },
      400
    );
  }
}
