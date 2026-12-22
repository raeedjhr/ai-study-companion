import { tokenize, type IndexedPage } from "./chunker";
import { extractCitations, formatCitation } from "./citations";
import type { Difficulty } from "./adaptive";
import type {
  CornellCue,
  CornellNoteSection,
  ExamTrap,
  MemoryHook,
  StudyAcronym,
  StudyPlanStep,
} from "@/types/study";

export type SourceKind = "pdf" | "pptx" | "text";

export interface SlideCoverageReport {
  coveredPages: number[];
  missingPages: number[];
  totalPages: number;
  isComplete: boolean;
}

export interface CompleteCornellResult {
  cues: CornellCue[];
  notes: CornellNoteSection[];
  summary: string;
}

export interface GeneratedStudyTricks {
  acronyms: StudyAcronym[];
  studyPlan: {
    recommendedOrder: StudyPlanStep[];
    activeRecallSteps: string[];
    spacedRepetitionTip: string;
    examTraps: ExamTrap[];
  };
  memoryHooks: MemoryHook[];
}

export interface DeckGlossaryEntry {
  term: string;
  definition: string;
  pageNumber: number;
}

export interface TestableFact {
  text: string;
  heading: string;
  pageNumber: number;
}

export interface SynthesizedExamQuestion {
  type: "mcq" | "short_answer";
  difficulty: Difficulty;
  prompt: string;
  options: string[] | null;
  correctAnswer: string;
  rubric: string | null;
  explanation: string;
  pageNumber: number;
}

// ---------- Boilerplate, Metadata, Reflow & Quality Filters ----------

const DANGLING_END_RE =
  /(?:\b(?:is|are|was|were|be|been|being|of|to|and|or|so|but|because|require|requires|include|includes|in|on|at|for|from|with|by|the|a|an|can|could|will|would|should|into|that|which|who|where|when|as|than|such|including|called|called a|very|more|most|their|its|your|our|between|through|under|over|about|following|below|above|such as|for example)|[,;:\-–—(])$/i;

const DANGLING_START_RE =
  /^(?:and|or|but|so|nor|yet|of|to|for|by|in|on|at|with|from|into|that|which|who|where|when|than|such|as|including|able to|called|is|are|was|were|be|been|it's|e\.g\.|i\.e\.|\(note)\b/i;

const BOILERPLATE_PATTERNS: RegExp[] = [
  /©|&copy;|\bcopyright\b|\ball rights reserved\b/i,
  /\bcisco confidential\b|\bcisco and\/or its affiliates\b/i,
  /\bjohn wiley\b|\bpearson education\b|\bmcgraw[\s-]?hill\b|\bcengage learning\b|\bspringer\b/i,
  /\bpresentation[_\s]?id\b/i,
  /\bprepared by\b|\bpresented by\b|\binstructor\s*:/i,
  /\bassoc\.?\s*prof\b|\bdr\.?\s+[A-Z][a-z]+\b|\bph\.?d\.?\b/i,
  /\buitm\b|\buniversiti teknologi\b|\bfaculty of\b|\bnorthern illinois university\b/i,
  /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i,
  /\b(?:bluman|marchewka)\s+chapter\s+\d+\b/i,
  /^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}(?:\s+\d{1,3})?$/i,
  /^\d{1,2}\s*[-–]\s*\d{1,3}$/,
  /^\d{1,3}$/,
  /^week\s+\d+(?:\s*[-–&]\s*\d+)?$/i,
  /^references?\s*:/i,
  /^https?:\/\//i,
  /^www\./i,
  /^\[Visual \/ (?:Diagram|Scanned)/i,
];

const LEARNING_OBJ_LINE_RE =
  /^(?:at the end of this (?:lesson|chapter|lecture|session|module)|upon completion|learning objectives?|lesson objectives?|chapter objectives?|course outcomes?|you will be able to|you should know|explain how|describe how|describe the|identify the|define what|list the|discuss the|understand the|be familiar with|apply basic programming|use python to|packet tracer\b|video demonstrates?\b|watch the video\b|activity\s*[-:]|lab\s*[-:]|exercise\s*[-:]|class activity)/i;

const NON_FACT_EXERCISE_RE =
  /^(?:calculate|compute|determine|find the|solve|sketch|draw|plot|construct|verify|prove|write the equation|state the|show that|example\s+\d+|figure\s+\d+|table\s+\d+|the data (?:shown )?below|given below|as shown below|in this example|click here|refer to|next slide|see figure|note:|\(?note:|what are|what is|how do|why is)\b/i;

const NON_TESTABLE_HEADING_RE =
  /^(?:learning objectives?|objectives?|lesson plan|agenda|outline|table of contents|contents|profile|biography|about me|ice breaking|thank you|thanks|any questions|q\s*&\s*a|references?|bibliography|summary of objectives|introduction to the internet of things|fifth edition)$/i;

export function normalizeExtractedLine(raw: string): string {
  return raw
    // Fix UTF-8-as-Latin1 mojibake
    .replace(/â€¢|â–ª|â— |â–¸|â—¦/g, "• ")
    .replace(/â€œ|â€ /g, '"')
    .replace(/â€™|â€˜/g, "'")
    .replace(/â€“|â€”/g, "-")
    .replace(/Â®/g, "®")
    .replace(/Â©/g, "©")
    .replace(/Â/g, " ")
    // Replace non-breaking spaces
    .replace(/\u00a0/g, " ")
    // Fix specific broken PDF kerning artifacts without merging real English words like "A sensor"
    .replace(/\bA\s+(nalytics?|lgorithms?|pplications?|rchitectures?|ssessments?|utomation|ttributes?)\b/g, "A$1")
    .replace(/\bY\s+(our|ield|ears?)\b/g, "Y$1")
    // Fix space before punctuation
    .replace(/\s+([,.;:!?])/g, "$1")
    // Fix split ALL-CAPS heading glued to sentence
    .replace(/\b([A-Z][A-Z0-9\s]{4,})([A-Z][a-z])/g, "$1: $2")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function isBoilerplateLine(line: string): boolean {
  const cleaned = normalizeExtractedLine(line)
    .replace(/^[-*•▪●◦‣–]\s*/, "")
    .trim();
  if (!cleaned || cleaned.length <= 2) return true;
  // Spaced-out banner titles like "I S P 6 1 1 - O P T I M I Z A T I O N" or "O N: T R A N S P O R T"
  if (/^(?:[A-Za-z0-9][:.;\-]?\s+){4,}[A-Za-z0-9]/.test(cleaned)) return true;
  return BOILERPLATE_PATTERNS.some((re) => re.test(cleaned));
}

export function isLearningObjectiveLine(line: string): boolean {
  const cleaned = normalizeExtractedLine(line)
    .replace(/^[-*•▪●◦‣–\d.)\s]+/, "")
    .trim();
  return LEARNING_OBJ_LINE_RE.test(cleaned);
}

export function isBareSectionHeading(line: string): boolean {
  const cleaned = normalizeExtractedLine(line)
    .replace(/^[-*•▪●◦‣–]\s*/, "")
    .trim();
  if (!cleaned) return true;
  if (
    /^(?:chapter|lesson|topic|section|module|unit|part)\s+\d+/i.test(cleaned) &&
    cleaned.length < 90 &&
    !/[.!?]\s+[A-Z]/.test(cleaned)
  ) {
    return true;
  }
  if (/^\d+(?:\.\d+)+\s+[A-Z][^\n.!?]{2,70}$/.test(cleaned)) {
    return true;
  }
  const words = cleaned.split(/\s+/);
  if (words.length <= 5 && !/[.!?=:;]/.test(cleaned)) {
    return true;
  }
  return false;
}

/**
 * Rejoins PDF/PPTX line-wrapped prose so broken fragments like:
 *   "The Internet of Things (IoT) is the\nconnection of millions of smart devices."
 * become a single complete sentence!
 */
export function reflowLines(lines: string[]): string[] {
  const result: string[] = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    if (result.length === 0) {
      result.push(line);
      continue;
    }

    const prev = result[result.length - 1];
    const isBullet = /^[-*•▪●◦‣]|\b\d+\.\s/.test(line);
    const isTable = line.includes(" | ") || prev.includes(" | ");
    const isHeadingLike =
      prev.length <= 60 &&
      !/[.!?,;]$/.test(prev) &&
      !DANGLING_END_RE.test(prev) &&
      /^[A-Z]/.test(prev) &&
      !/^[a-z]/.test(line);

    const prevEndsIncomplete =
      DANGLING_END_RE.test(prev) ||
      (!/[.!?:;]$/.test(prev) && !isHeadingLike && prev.length >= 25);

    const startsContinuation =
      /^[a-z(]/.test(line) ||
      /^(?:and|or|to|of|for|by|in|with|that|which|where|as|the|a|an)\b/i.test(line);

    if (
      !isBullet &&
      !isTable &&
      prev.length < 240 &&
      (DANGLING_END_RE.test(prev) || (prevEndsIncomplete && startsContinuation))
    ) {
      // Handle hyphenated word split at EOL ("optimiza-\ntion")
      if (/[a-z]-$/i.test(prev) && /^[a-z]/i.test(line)) {
        result[result.length - 1] = `${prev.slice(0, -1)}${line}`;
      } else {
        result[result.length - 1] = `${prev} ${line}`.replace(/\s{2,}/g, " ");
      }
    } else {
      result.push(line);
    }
  }

  return result;
}

function mergeWrappedHeadingLines(lines: string[]): { heading: string; consumedCount: number } {
  if (lines.length === 0) return { heading: "", consumedCount: 0 };
  let first = normalizeExtractedLine(lines[0]).replace(/^#+\s*/, "").trim();
  let consumed = 1;

  while (
    consumed < lines.length &&
    consumed < 3 &&
    first.length < 75 &&
    !first.endsWith(".")
  ) {
    const next = normalizeExtractedLine(lines[consumed]).replace(/^#+\s*/, "").trim();
    const shouldMerge =
      next.length > 0 &&
      next.length <= 45 &&
      !next.endsWith(".") &&
      !next.includes(":") &&
      (DANGLING_END_RE.test(first) ||
        (first.length <= 28 && !/[a-z]{3,}\s+[a-z]{3,}\s+[a-z]{3,}\s+[a-z]{3,}/.test(next)));

    if (!shouldMerge) break;
    if (/^[-*•▪●◦‣–]|^\d+\.\d+/.test(next)) break;
    first = `${first} ${next}`.replace(/\s{2,}/g, " ").trim();
    consumed += 1;
  }

  return { heading: first.replace(/[:\-–]+$/, "").trim(), consumedCount: consumed };
}

function getCleanRawLines(content: string): string[] {
  return content
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map(normalizeExtractedLine)
    .filter((l) => l.length > 0 && !isBoilerplateLine(l));
}

export function deriveSlideHeading(content: string, fallbackIndex: number): string {
  const cleanLines = getCleanRawLines(content).map((l) =>
    l.replace(/^[-*•▪●◦‣–]\s*/, "").replace(/^#+\s*/, "").trim()
  );

  if (cleanLines.length > 0) {
    const { heading } = mergeWrappedHeadingLines(cleanLines);
    const words = heading.split(/\s+/);
    // Use heading only if it's crisp and does NOT look like a trailing broken sentence
    if (
      heading.length >= 3 &&
      heading.length <= 72 &&
      !heading.endsWith(".") &&
      !DANGLING_END_RE.test(heading) &&
      words.length <= 10
    ) {
      return heading;
    }
  }

  const topTerms = Array.from(new Set(tokenize(cleanLines.join(" ")))).slice(0, 3);
  if (topTerms.length > 0) {
    return topTerms.map((t) => t.charAt(0).toUpperCase() + t.slice(1)).join(" ");
  }
  return `Section ${fallbackIndex}`;
}

export function extractAllSlideLines(content: string): string[] {
  const cleanedRaw = content
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map(normalizeExtractedLine)
    .filter((l) => l.length > 0 && !isBoilerplateLine(l));

  // Reflow wrapped PDF/PPTX prose BEFORE stripping bullets/splitting sentences
  const reflowed = reflowLines(cleanedRaw).map((l) =>
    l.replace(/^[-*•▪●◦‣–]\s*/, "").replace(/^#+\s*/, "").trim()
  );

  const items: string[] = [];
  const seen = new Set<string>();

  for (const line of reflowed) {
    const isTable = line.includes(" | ");
    const isNotes = /^Speaker Notes:/i.test(line);
    if (!isTable && !isNotes && line.length > 180) {
      const sents = line
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 12 && !isBoilerplateLine(s));
      for (const s of sents) {
        const key = s.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          items.push(s);
        }
      }
    } else {
      const key = line.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        items.push(line);
      }
    }
  }
  return items;
}

export function isNonTestableSlide(page: IndexedPage): boolean {
  const cleanLines = getCleanRawLines(page.content);
  if (cleanLines.length === 0) return true;

  const heading = deriveSlideHeading(page.content, page.pageNumber);
  if (NON_TESTABLE_HEADING_RE.test(heading)) return true;

  const objectiveHits = cleanLines.filter((l) => isLearningObjectiveLine(l)).length;
  if (objectiveHits >= 2) return true;

  const substantiveLines = extractAllSlideLines(page.content).filter(
    (l) => !isBareSectionHeading(l) && !isLearningObjectiveLine(l) && l.length >= 25
  );
  const substantiveWords = substantiveLines.join(" ").split(/\s+/).filter(Boolean).length;
  const structuredDefCount = cleanLines.filter((l) =>
    /^[-*•▪●\d.)]\s*[A-Za-z][A-Za-z0-9\s\-/]{2,36}:\s+.+/.test(l)
  ).length;

  if (page.pageNumber === 1 && substantiveWords < 28 && structuredDefCount < 3) return true;
  if (substantiveWords < 12 && structuredDefCount < 2) return true;

  return false;
}

function buildFactualExtraExplanation(
  heading: string,
  items: string[],
  pageNumber: number,
  sourceType?: SourceKind
): string {
  const unit = sourceType === "pptx" ? `Slide ${pageNumber}` : `Page ${pageNumber}`;
  const hasFormula = items.some((l) => /[=∑σθλμ≤≥±]|->|\^/.test(l));
  const hasTable = items.some((l) => l.includes(" | "));
  const hasVs = items.some((l) => /\bvs\.?\b|\bversus\b|\bdifference\b|\bcompare\b/i.test(l));
  const keyTerms = Array.from(new Set(tokenize(items.join(" ")))).slice(0, 5);

  const parts: string[] = [
    `This study aid summarizes how to read ${unit} ("${heading}") without adding outside claims.`,
  ];
  if (hasFormula) {
    parts.push(
      "Formula focus: define every symbol and check what happens to the output when each input increases or decreases."
    );
  }
  if (hasTable) {
    parts.push(
      "Table focus: read row-by-column to contrast attributes across entries instead of memorizing isolated cells."
    );
  }
  if (hasVs) {
    parts.push(
      "Comparison focus: examiners frequently swap contrasted terms on this slide—practice stating how each differs in one sentence."
    );
  }
  if (keyTerms.length >= 2) {
    parts.push(`Anchor keywords to recall aloud: ${keyTerms.join(", ")}.`);
  }
  if (parts.length === 1) {
    parts.push(
      "Test yourself by hiding the bullets and reconstructing the main point using only the cue question."
    );
  }
  return parts.join(" ");
}

export function buildCompleteSlideNotes(
  title: string,
  pages: IndexedPage[],
  sourceType: SourceKind = "pdf"
): CompleteCornellResult {
  const ordered = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  const cues: CornellCue[] = [];
  const notes: CornellNoteSection[] = [];
  const unitPlural = sourceType === "pptx" ? "slides" : "pages";

  for (const p of ordered) {
    const cite = formatCitation(p.pageNumber, sourceType);
    const heading = deriveSlideHeading(p.content, p.pageNumber);
    const cleanLines = getCleanRawLines(p.content).map((l) =>
      l.replace(/^[-*•▪●◦‣–]\s*/, "").replace(/^#+\s*/, "").trim()
    );
    const { consumedCount } = mergeWrappedHeadingLines(cleanLines);

    let bodyLines = extractAllSlideLines(cleanLines.slice(consumedCount).join("\n"));
    if (bodyLines.length === 0) {
      bodyLines = [
        extractAllSlideLines(p.content).join(" ") ||
          p.content.replace(/\s+/g, " ").trim() ||
          `Content of ${cite}`,
      ];
    }

    const bullets = bodyLines.map((line) => {
      const cleaned = line.replace(/\.+$/, "").trim();
      return /\[(?:p\.|page|slide)/i.test(cleaned) ? cleaned : `${cleaned} ${cite}`;
    });

    const hasFormula = bodyLines.some((l) => /[=∑σθλμ≤≥±]/.test(l));
    const hasTable = bodyLines.some((l) => l.includes(" | "));
    const hasVs = bodyLines.some((l) => /\bvs\.?\b|\bversus\b|\bcompare\b/i.test(l));
    const tag = hasFormula
      ? "Formula"
      : hasTable
      ? "Table"
      : hasVs
      ? "Comparison"
      : p.pageNumber === 1
      ? "Overview"
      : "Core Slide";

    cues.push({
      question: `Explain "${heading}" and recall all ${bodyLines.length} key point${
        bodyLines.length === 1 ? "" : "s"
      } from ${cite}.`,
      tag,
      pageNumber: p.pageNumber,
    });

    notes.push({
      heading,
      pageNumber: p.pageNumber,
      bullets,
      extraExplanation: buildFactualExtraExplanation(
        heading,
        bodyLines,
        p.pageNumber,
        sourceType
      ),
    });
  }

  const summaryHeadings = ordered
    .filter((p) => !isNonTestableSlide(p))
    .slice(0, 12)
    .map(
      (p) => `${deriveSlideHeading(p.content, p.pageNumber)} ${formatCitation(p.pageNumber, sourceType)}`
    )
    .join(", ");

  const summary = `Complete 100% grounded synthesis of "${title}" (${ordered.length}/${ordered.length} ${unitPlural} covered — 0 skipped)${
    summaryHeadings ? `: ${summaryHeadings}` : ""
  }. Every key point, term, formula, table row, and speaker note from each slide is preserved above; conceptual study hints appear separately under "Extra Explanation".`;

  return { cues, notes, summary };
}

export function computeSlideCoverage(
  notes: CornellNoteSection[],
  totalPages: number
): SlideCoverageReport {
  const safeTotal = Math.max(0, Math.floor(totalPages));
  const coveredSet = new Set<number>();

  for (const sec of notes) {
    if (typeof sec.pageNumber === "number" && sec.pageNumber >= 1 && sec.pageNumber <= safeTotal) {
      coveredSet.add(sec.pageNumber);
    }
    for (const b of sec.bullets) {
      const ext = extractCitations(b, safeTotal);
      for (const p of ext.validPages) coveredSet.add(p);
    }
  }

  const coveredPages = Array.from(coveredSet).sort((a, b) => a - b);
  const missingPages: number[] = [];
  for (let i = 1; i <= safeTotal; i++) {
    if (!coveredSet.has(i)) missingPages.push(i);
  }

  return {
    coveredPages,
    missingPages,
    totalPages: safeTotal,
    isComplete: missingPages.length === 0 && safeTotal > 0,
  };
}

export function ensureCompleteSlideCoverage(
  generated: CompleteCornellResult,
  pages: IndexedPage[],
  sourceType: SourceKind = "pdf"
): CompleteCornellResult {
  const maxPage = Math.max(...pages.map((p) => p.pageNumber), 1);
  const coverage = computeSlideCoverage(generated.notes, maxPage);
  if (coverage.isComplete) return generated;

  const missingSet = new Set(coverage.missingPages);
  const missingPages = pages.filter((p) => missingSet.has(p.pageNumber));
  if (missingPages.length === 0) return generated;

  const fallback = buildCompleteSlideNotes("", missingPages, sourceType);
  return {
    cues: [...generated.cues, ...fallback.cues].sort((a, b) => a.pageNumber - b.pageNumber),
    notes: [...generated.notes, ...fallback.notes].sort(
      (a, b) => (a.pageNumber ?? 9999) - (b.pageNumber ?? 9999)
    ),
    summary: generated.summary,
  };
}

// ---------- Study Tricks, Acronyms & Memory Aids ----------

function shortTermFromLine(line: string): string {
  const cleaned = normalizeExtractedLine(line)
    .replace(/^[-*•▪●‣\d.)\s]+/, "")
    .replace(/^Speaker Notes:\s*/i, "")
    .trim();
  const colonIdx = cleaned.indexOf(":");
  if (colonIdx > 1 && colonIdx <= 42) {
    return cleaned.slice(0, colonIdx).trim();
  }
  return cleaned.split(/\s+/).slice(0, 4).join(" ").replace(/[,.;:]+$/, "");
}

function firstAlphaLetter(term: string): string | null {
  const m = term.match(/[A-Za-z]/);
  return m ? m[0].toUpperCase() : null;
}

function buildRecallSentence(letters: string[]): string {
  const bank: Record<string, string> = {
    A: "Always", B: "Bring", C: "Clear", D: "Data", E: "Every",
    F: "Find", G: "Great", H: "Help", I: "Inspect", J: "Just",
    K: "Keep", L: "Learn", M: "Master", N: "Note", O: "Observe",
    P: "Practice", Q: "Quickly", R: "Review", S: "Study", T: "Test",
    U: "Use", V: "Verify", W: "Write", X: "eXplore", Y: "Your", Z: "Zero",
  };
  return letters.map((l) => bank[l] ?? l).join(" ");
}

export function buildStudyTricks(
  title: string,
  pages: IndexedPage[],
  sourceType: SourceKind = "pdf"
): GeneratedStudyTricks {
  const ordered = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  const contentPages = ordered.filter((p) => !isNonTestableSlide(p));
  const scanPages = contentPages.length > 0 ? contentPages : ordered;

  const acronyms: StudyAcronym[] = [];
  const usedAcronymKeys = new Set<string>();

  for (const p of scanPages) {
    if (acronyms.length >= 4) break;
    const rawLines = p.content
      .split("\n")
      .map(normalizeExtractedLine)
      .filter((l) => l.length > 0 && !isBoilerplateLine(l) && !isLearningObjectiveLine(l))
      .filter((l) => /^[-*•▪●\d.)]/.test(l) || /^[A-Za-z][A-Za-z0-9\s\-/]{2,36}:\s+.+/.test(l));

    const candidates = rawLines
      .map((l) => shortTermFromLine(l))
      .filter(
        (t) =>
          t.length >= 3 &&
          t.length <= 42 &&
          firstAlphaLetter(t) !== null &&
          !isBoilerplateLine(t) &&
          !/^speaker notes$/i.test(t)
      );

    const uniqueTerms: string[] = [];
    const seenT = new Set<string>();
    for (const c of candidates) {
      const k = c.toLowerCase();
      if (!seenT.has(k)) {
        seenT.add(k);
        uniqueTerms.push(c);
      }
      if (uniqueTerms.length === 6) break;
    }

    if (uniqueTerms.length >= 3) {
      const entries = uniqueTerms.map((term) => ({
        letter: firstAlphaLetter(term)!,
        term,
        pageNumber: p.pageNumber,
      }));
      const code = entries.map((e) => e.letter).join("");
      const key = `${p.pageNumber}-${code}`;
      if (!usedAcronymKeys.has(key)) {
        usedAcronymKeys.add(key);
        const heading = deriveSlideHeading(p.content, p.pageNumber);
        acronyms.push({
          acronym: code,
          title: heading,
          mnemonicPhrase: buildRecallSentence(entries.map((e) => e.letter)),
          entries,
          sourcePages: [p.pageNumber],
        });
      }
    }
  }

  if (acronyms.length < 3 && scanPages.length >= 3) {
    const sampleCount = Math.min(6, scanPages.length);
    const stride = scanPages.length / sampleCount;
    const entries: StudyAcronym["entries"] = [];
    for (let i = 0; i < sampleCount; i++) {
      const p = scanPages[Math.min(scanPages.length - 1, Math.floor(i * stride))];
      const heading = shortTermFromLine(deriveSlideHeading(p.content, p.pageNumber));
      const letter = firstAlphaLetter(heading);
      if (letter) {
        entries.push({ letter, term: heading, pageNumber: p.pageNumber });
      }
    }
    if (entries.length >= 3) {
      acronyms.unshift({
        acronym: entries.map((e) => e.letter).join(""),
        title: `Core Concepts Roadmap — ${title.slice(0, 38)}`,
        mnemonicPhrase: buildRecallSentence(entries.map((e) => e.letter)),
        entries,
        sourcePages: Array.from(new Set(entries.map((e) => e.pageNumber))),
      });
    }
  }

  const examTraps: ExamTrap[] = [];
  const seenTraps = new Set<string>();
  for (const p of scanPages) {
    if (examTraps.length >= 6) break;
    const facts = extractTestableFacts(p);
    for (const f of facts) {
      const isTrap =
        /\b(vs\.?|versus|difference between|compare|unlike|contrast|misleading|pitfall|avoid|never|not\s+invertible|confus|mistake)\b/i.test(
          f.text
        );
      if (!isTrap) continue;
      const key = f.text.slice(0, 40).toLowerCase();
      if (seenTraps.has(key)) continue;
      seenTraps.add(key);

      const vsMatch = f.text.match(
        /([A-Za-z0-9\s\-]{3,28})\s+(?:vs\.?|versus)\s+([A-Za-z0-9\s\-]{3,28})/i
      );
      examTraps.push({
        label: vsMatch ? `${vsMatch[1].trim()} vs. ${vsMatch[2].trim()}` : f.heading,
        detail: f.text.slice(0, 220),
        pageNumber: p.pageNumber,
      });
      if (examTraps.length >= 6) break;
    }
  }

  if (examTraps.length === 0 && scanPages.length >= 2) {
    const p1 = scanPages[0];
    const p2 = scanPages[Math.min(scanPages.length - 1, Math.floor(scanPages.length / 2))];
    examTraps.push({
      label: `${deriveSlideHeading(p1.content, p1.pageNumber)} vs. ${deriveSlideHeading(
        p2.content,
        p2.pageNumber
      )}`,
      detail: `Do not mix up definitions across sections—verify which exact terms belong to ${formatCitation(
        p1.pageNumber,
        sourceType
      )} versus ${formatCitation(p2.pageNumber, sourceType)}.`,
      pageNumber: p1.pageNumber,
    });
  }

  const unit = sourceType === "pptx" ? "Slides" : "Pages";
  const third = Math.max(1, Math.ceil(ordered.length / 3));
  const recommendedOrder: StudyPlanStep[] = [];
  const passes = [
    {
      phase: "Pass 1: Big Picture & Definitions",
      slice: ordered.slice(0, third),
      goal: "Skim titles and core terms so you know the vocabulary before memorizing details.",
    },
    {
      phase: "Pass 2: Mechanisms, Formulas & Tables",
      slice: ordered.slice(third, third * 2),
      goal: "Work through every step, formula, or comparison row and cover the slide to explain it aloud.",
    },
    {
      phase: "Pass 3: Synthesis & Exam Practice",
      slice: ordered.slice(third * 2),
      goal: "Connect earlier concepts to later applications, then run a Slide-Range or All-Slides mock test.",
    },
  ];
  for (const pass of passes) {
    if (pass.slice.length === 0) continue;
    const start = pass.slice[0].pageNumber;
    const end = pass.slice[pass.slice.length - 1].pageNumber;
    recommendedOrder.push({
      phase: pass.phase,
      rangeLabel: start === end ? `${unit} ${start}` : `${unit} ${start}–${end}`,
      pageNumbers: pass.slice.map((p) => p.pageNumber),
      goal: pass.goal,
    });
  }

  const activeRecallSteps = [
    `Read the Cornell Notes Cue Column first and try answering out loud before opening any ${formatCitation(
      1,
      sourceType
    )} citation.`,
    acronyms.length > 0
      ? `Write down the mnemonic "${acronyms[0].acronym}" (${acronyms[0].mnemonicPhrase}) from memory and expand every letter.`
      : `List the headings of all ${ordered.length} ${unit.toLowerCase()} from memory in order.`,
    `Flag every question you miss in the Exam Simulator, then jump straight to its cited slide and re-test only those slides.`,
  ];

  const spacedRepetitionTip =
    ordered.length <= 10
      ? `Short deck (${ordered.length} ${unit.toLowerCase()}): review due SM-2 flashcards today, Day 1, and Day 3 before the exam.`
      : `Full deck (${ordered.length} ${unit.toLowerCase()}): split into batches of ~${Math.ceil(
          ordered.length / 3
        )} ${unit.toLowerCase()} per day, rating tough cards "Again (1)" so SM-2 brings them back within 24 hours.`;

  const memoryHooks: MemoryHook[] = [];
  const seenTerms = new Set<string>();
  const glossary = extractDeckGlossary(scanPages);
  for (const g of glossary) {
    if (memoryHooks.length >= 6) break;
    const k = g.term.toLowerCase();
    if (seenTerms.has(k)) continue;
    seenTerms.add(k);
    const anchors = Array.from(new Set(tokenize(g.definition))).slice(0, 3);
    memoryHooks.push({
      concept: g.term,
      slideDefinition: `${g.definition.replace(/\.+$/, "")}.`,
      memoryAid: `Link "${g.term}" directly to its anchor cues (${anchors.join(" → ") || "core rule"}) and imagine explaining it in one sentence.`,
      pageNumber: g.pageNumber,
    });
  }

  if (memoryHooks.length < 3) {
    for (const p of scanPages) {
      if (memoryHooks.length >= 4) break;
      const fact = extractTestableFacts(p)[0];
      if (!fact || seenTerms.has(fact.heading.toLowerCase())) continue;
      seenTerms.add(fact.heading.toLowerCase());
      const anchors = Array.from(new Set(tokenize(fact.text))).slice(0, 3);
      memoryHooks.push({
        concept: fact.heading,
        slideDefinition: fact.text,
        memoryAid: `Picture "${fact.heading}" as a folder labeled [${anchors.join(" / ") || "key idea"}] so one keyword unlocks the rest of ${formatCitation(
          p.pageNumber,
          sourceType
        )}.`,
        pageNumber: p.pageNumber,
      });
    }
  }

  return {
    acronyms,
    studyPlan: {
      recommendedOrder,
      activeRecallSteps,
      spacedRepetitionTip,
      examTraps,
    },
    memoryHooks,
  };
}

// ---------- High-Quality Exam Synthesis (Glossary, Cloze, True Statement, Short Answer) ----------

const SKIP_TERMS_RE =
  /^(?:speaker notes|example|note|notes|table|figure|chapter|lesson|week|slide|page|definition|summary|introduction|overview|reference|references|learning objectives?|objective|key point|remember|hint|tip|question|answer|solution|step\s*\d+|part\s*\d+)$/i;

function isCleanCompleteSentence(s: string): boolean {
  const t = s.trim();
  if (t.length < 38 || t.length > 220) return false;
  if (t.endsWith("?") || t.endsWith(":") || t.endsWith(",")) return false;
  if (DANGLING_START_RE.test(t) || DANGLING_END_RE.test(t.replace(/[.!]+$/, ""))) return false;
  if (NON_FACT_EXERCISE_RE.test(t) || isLearningObjectiveLine(t) || isBoilerplateLine(t)) {
    return false;
  }
  const words = t.split(/\s+/);
  if (words.length < 7) return false;
  if (!/^[A-Z"“]/.test(t)) return false;
  return true;
}

export function extractDeckGlossary(pages: IndexedPage[]): DeckGlossaryEntry[] {
  const entries: DeckGlossaryEntry[] = [];
  const seen = new Set<string>();

  for (const p of pages) {
    if (isNonTestableSlide(p)) continue;
    const lines = extractAllSlideLines(p.content);
    for (const line of lines) {
      if (
        /^Speaker Notes:/i.test(line) ||
        line.includes(" | ") ||
        isLearningObjectiveLine(line) ||
        NON_FACT_EXERCISE_RE.test(line)
      ) {
        continue;
      }

      let term = "";
      let def = "";

      const colonMatch = line.match(/^([A-Z][A-Za-z0-9\s()\-/]{2,36}):\s+(.{25,220})$/);
      if (colonMatch) {
        term = colonMatch[1].trim();
        def = colonMatch[2].trim();
      } else {
        const verbMatch = line.match(
          /^([A-Z][A-Za-z0-9\s()\-/]{2,34})\s+(is defined as|refers to|is the|is a|is an|are the|means|measures|represents|describes|consists of|enables|controls|automates|stores|predicts|uses)\s+(.{22,190})$/
        );
        if (verbMatch) {
          term = verbMatch[1].trim();
          def = `${verbMatch[2].trim()} ${verbMatch[3].trim()}`;
        }
      }

      if (!term || !def) continue;
      if (term.split(/\s+/).length > 5) continue;
      if (SKIP_TERMS_RE.test(term) || isBoilerplateLine(term) || isBoilerplateLine(def)) continue;
      if (DANGLING_START_RE.test(term) || /^(?:it|this|that|they|these|those|we|you|here|there|now)\b/i.test(term)) {
        continue;
      }

      const cleanDef = def.replace(/[.!]+$/, "").trim();
      if (cleanDef.length < 28 || cleanDef.length > 200) continue;
      if (DANGLING_END_RE.test(cleanDef)) continue;

      const key = term.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      entries.push({
        term,
        definition: cleanDef.charAt(0).toUpperCase() + cleanDef.slice(1) + ".",
        pageNumber: p.pageNumber,
      });
    }
  }

  return entries;
}

export function extractTestableFacts(page: IndexedPage): TestableFact[] {
  const heading = deriveSlideHeading(page.content, page.pageNumber);
  const rawLines = extractAllSlideLines(page.content);
  const facts: TestableFact[] = [];
  const seen = new Set<string>();

  for (const line of rawLines) {
    if (
      /^Speaker Notes:/i.test(line) ||
      line.includes(" | ") ||
      isBoilerplateLine(line) ||
      isLearningObjectiveLine(line) ||
      isBareSectionHeading(line) ||
      NON_FACT_EXERCISE_RE.test(line)
    ) {
      continue;
    }

    const cleaned = line.replace(/\s{2,}/g, " ").trim();
    if (cleaned.toLowerCase() === heading.toLowerCase()) continue;

    const finalSentence = /[.!]$/.test(cleaned) ? cleaned : `${cleaned}.`;
    if (!isCleanCompleteSentence(finalSentence)) continue;

    // Must contain a genuine verb / factual relation
    if (
      !/\b(?:is|are|was|were|can|will|may|must|uses?|allows?|enables?|provides?|helps?|measures?|defines?|creates?|produces?|reduces?|increases?|connects?|collects?|stores?|processes?|converts?|predicts?|calculates?|requires?|consists?|divides?|combines?|represents?|controls?|tracks?|analyzes?|means|refers|involves?|depends?|determines?|minimizes?|maximizes?|improves?|optimizes?|affects?|supports?|gives?|takes?|forms?|explains?)\b|[:=]/i.test(
        finalSentence
      )
    ) {
      continue;
    }

    const key = finalSentence.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    facts.push({
      text: finalSentence,
      heading,
      pageNumber: page.pageNumber,
    });
  }

  return facts;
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

function cleanStemTopic(heading: string, topicName: string): string {
  const h = heading.trim();
  const t = topicName.trim();
  if (!t || h.toLowerCase() === t.toLowerCase() || h.toLowerCase().includes(t.toLowerCase())) {
    return h;
  }
  if (t.toLowerCase().includes(h.toLowerCase())) return t;
  return h;
}

/**
 * Generates realistic, university-grade, strictly deck-grounded exam questions.
 */
export function synthesizeExamQuestion(input: {
  page: IndexedPage;
  allPages: IndexedPage[];
  topicName: string;
  difficulty: Difficulty;
  sourceType: SourceKind;
  questionIndex: number;
  glossary?: DeckGlossaryEntry[];
  allFacts?: TestableFact[];
  forceType?: "mcq" | "short_answer";
}): SynthesizedExamQuestion {
  const { page, allPages, topicName, difficulty, sourceType, questionIndex } = input;
  const cite = formatCitation(page.pageNumber, sourceType);
  const heading = deriveSlideHeading(page.content, page.pageNumber);
  const cleanLabel = cleanStemTopic(heading, topicName);

  const glossary = input.glossary ?? extractDeckGlossary(allPages);
  const allFacts =
    input.allFacts ??
    allPages
      .filter((p) => !isNonTestableSlide(p))
      .flatMap((p) => extractTestableFacts(p));

  const pageGlossary = glossary.filter((g) => g.pageNumber === page.pageNumber);
  const pageFacts = allFacts.filter((f) => f.pageNumber === page.pageNumber);
  const isShortAnswer = input.forceType
    ? input.forceType === "short_answer"
    : (questionIndex + 1) % 4 === 0;

  // --- Short Answer ---
  if (isShortAnswer) {
    const g = pageGlossary[questionIndex % Math.max(1, pageGlossary.length)];
    if (g && pageGlossary.length > 0) {
      const keywords = Array.from(new Set(tokenize(`${g.term} ${g.definition}`))).slice(0, 5);
      return {
        type: "short_answer",
        difficulty: difficulty === "easy" ? "medium" : difficulty,
        prompt: `Define "${g.term}" and explain its significance under "${cleanLabel}" ${cite}.`,
        options: null,
        correctAnswer: `${g.term}: ${g.definition}`,
        rubric: `Answer should accurately explain "${g.term}" using concepts such as: ${keywords.join(", ")}.`,
        explanation: `Grounded definition from ${cite}: ${g.term} — ${g.definition}`,
        pageNumber: page.pageNumber,
      };
    }

    const fact =
      pageFacts[questionIndex % Math.max(1, pageFacts.length)] ??
      allFacts[questionIndex % Math.max(1, allFacts.length)];
    const refText =
      fact?.text ??
      `Core principle discussed under "${cleanLabel}" on ${cite}.`;
    const keywords = Array.from(new Set(tokenize(refText))).slice(0, 5);
    const hasVs = /\bvs\.?\b|\bversus\b|\bdifference\b/i.test(refText);

    return {
      type: "short_answer",
      difficulty: difficulty === "easy" ? "medium" : difficulty,
      prompt: hasVs
        ? `Compare and contrast the concepts discussed under "${cleanLabel}" ${cite}.`
        : `Explain the key principle covered under "${fact?.heading || cleanLabel}" in your own words ${cite}.`,
      options: null,
      correctAnswer: refText,
      rubric: `Include core terms such as: ${keywords.join(", ")}.`,
      explanation: `Reference statement from ${cite}: ${refText}`,
      pageNumber: fact?.pageNumber ?? page.pageNumber,
    };
  }

  // --- MCQ Archetype A: Term Identification from Definition ---
  if (pageGlossary.length > 0 && glossary.length >= 4 && questionIndex % 3 === 0) {
    const target = pageGlossary[questionIndex % pageGlossary.length];
    const otherTerms = glossary
      .filter((g) => g.term.toLowerCase() !== target.term.toLowerCase())
      .map((g) => g.term);
    const uniqueDistractors: string[] = [];
    for (const t of deterministicShuffle(otherTerms, page.pageNumber * 13 + questionIndex * 7)) {
      if (!uniqueDistractors.some((u) => u.toLowerCase() === t.toLowerCase())) {
        uniqueDistractors.push(t);
      }
      if (uniqueDistractors.length === 3) break;
    }
    if (uniqueDistractors.length === 3) {
      return {
        type: "mcq",
        difficulty,
        prompt: `Which concept from the lecture is defined as: "${target.definition}"`,
        options: deterministicShuffle(
          [target.term, ...uniqueDistractors],
          page.pageNumber * 29 + questionIndex * 11
        ),
        correctAnswer: target.term,
        rubric: null,
        explanation: `${target.term} is defined as: "${target.definition}" ${cite}`,
        pageNumber: page.pageNumber,
      };
    }
  }

  // --- MCQ Archetype B: Definition Selection ---
  if (pageGlossary.length > 0 && glossary.length >= 4 && questionIndex % 3 === 1) {
    const target = pageGlossary[questionIndex % pageGlossary.length];
    const otherDefs = glossary
      .filter((g) => g.term.toLowerCase() !== target.term.toLowerCase())
      .map((g) => g.definition);
    const uniqueDistractors: string[] = [];
    for (const d of deterministicShuffle(otherDefs, page.pageNumber * 17 + questionIndex * 5)) {
      if (!uniqueDistractors.some((u) => u.toLowerCase() === d.toLowerCase())) {
        uniqueDistractors.push(d);
      }
      if (uniqueDistractors.length === 3) break;
    }
    if (uniqueDistractors.length === 3) {
      return {
        type: "mcq",
        difficulty,
        prompt: `In "${cleanLabel}", what best describes "${target.term}"?`,
        options: deterministicShuffle(
          [target.definition, ...uniqueDistractors],
          page.pageNumber * 37 + questionIndex * 19
        ),
        correctAnswer: target.definition,
        rubric: null,
        explanation: `According to ${cite}, "${target.term}" — ${target.definition}`,
        pageNumber: page.pageNumber,
      };
    }
  }

  // --- MCQ Archetype C: Fill-in-the-Blank (Cloze) ---
  if (pageGlossary.length > 0 && glossary.length >= 4 && questionIndex % 3 === 2) {
    const target = pageGlossary[questionIndex % pageGlossary.length];
    const factWithTerm = pageFacts.find((f) =>
      f.text.toLowerCase().includes(target.term.toLowerCase())
    );
    if (factWithTerm) {
      const escaped = target.term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const masked = factWithTerm.text.replace(new RegExp(`\\b${escaped}\\b`, "i"), "________");
      if (masked !== factWithTerm.text) {
        const otherTerms = glossary
          .filter((g) => g.term.toLowerCase() !== target.term.toLowerCase())
          .map((g) => g.term);
        const uniqueDistractors: string[] = [];
        for (const t of deterministicShuffle(otherTerms, page.pageNumber * 23 + questionIndex * 3)) {
          if (!uniqueDistractors.some((u) => u.toLowerCase() === t.toLowerCase())) {
            uniqueDistractors.push(t);
          }
          if (uniqueDistractors.length === 3) break;
        }
        if (uniqueDistractors.length === 3) {
          return {
            type: "mcq",
            difficulty,
            prompt: `Fill in the blank based on "${cleanLabel}": "${masked}"`,
            options: deterministicShuffle(
              [target.term, ...uniqueDistractors],
              page.pageNumber * 41 + questionIndex * 13
            ),
            correctAnswer: target.term,
            rubric: null,
            explanation: `Complete statement from ${cite}: "${factWithTerm.text}"`,
            pageNumber: page.pageNumber,
          };
        }
      }
    }
  }

  // --- MCQ Archetype D: Clean Complete-Sentence TRUE Statement MCQ ---
  const factPool = pageFacts.length > 0 ? pageFacts : allFacts;
  const chosenFact = factPool[questionIndex % Math.max(1, factPool.length)];

  if (chosenFact) {
    const distractors = buildDeckGroundedDistractors(
      chosenFact.text,
      allPages,
      chosenFact.pageNumber,
      chosenFact.heading
    );
    return {
      type: "mcq",
      difficulty,
      prompt: `Regarding "${chosenFact.heading}", which of the following statements is TRUE according to the lecture?`,
      options: deterministicShuffle(
        [chosenFact.text, ...distractors],
        chosenFact.pageNumber * 31 + questionIndex * 17
      ),
      correctAnswer: chosenFact.text,
      rubric: null,
      explanation: `Verified directly on ${formatCitation(
        chosenFact.pageNumber,
        sourceType
      )}: "${chosenFact.text}"`,
      pageNumber: chosenFact.pageNumber,
    };
  }

  const fallbackLine =
    extractAllSlideLines(page.content).find((l) => !isLearningObjectiveLine(l) && l.length >= 25) ??
    `Key concept covered under "${cleanLabel}".`;
  const finalFallback = /[.!]$/.test(fallbackLine) ? fallbackLine : `${fallbackLine}.`;
  return {
    type: "mcq",
    difficulty,
    prompt: `Which statement best summarizes "${cleanLabel}"?`,
    options: deterministicShuffle(
      [
        finalFallback,
        ...buildDeckGroundedDistractors(finalFallback, allPages, page.pageNumber, cleanLabel),
      ],
      page.pageNumber * 19 + questionIndex * 7
    ),
    correctAnswer: finalFallback,
    rubric: null,
    explanation: `Verified on ${cite}: "${finalFallback}"`,
    pageNumber: page.pageNumber,
  };
}

export function buildDeckGroundedDistractors(
  correctStatement: string,
  allPages: IndexedPage[],
  sourcePage: number,
  topicName = ""
): string[] {
  const normCorrect = correctStatement.trim();
  const candidates: string[] = [];

  for (const p of allPages) {
    if (p.pageNumber === sourcePage || isNonTestableSlide(p)) continue;
    for (const f of extractTestableFacts(p)) {
      if (f.text.toLowerCase() !== normCorrect.toLowerCase()) {
        candidates.push(f.text);
      }
    }
  }

  // If every other slide was too short for extractTestableFacts (e.g., concise bullet deck),
  // fall back to clean non-boilerplate, non-objective lines from other pages before neutral text.
  if (candidates.length === 0) {
    for (const p of allPages) {
      if (p.pageNumber === sourcePage) continue;
      for (const l of extractAllSlideLines(p.content)) {
        if (
          !isBoilerplateLine(l) &&
          !isLearningObjectiveLine(l) &&
          l.length >= 25 &&
          l.toLowerCase() !== normCorrect.toLowerCase()
        ) {
          candidates.push(/[.!]$/.test(l) ? l : `${l}.`);
        }
      }
    }
  }

  const subjectLabel = topicName.trim() || "this topic";
  const neutralFallbacks = [
    `The lecture explicitly states that ${subjectLabel} is outside the scope of this course.`,
    `None of the concepts introduced for ${subjectLabel} apply to the examples in this chapter.`,
    `According to the notes, ${subjectLabel} requires ignoring all inputs and assumptions.`,
    `The chapter defines ${subjectLabel} as unrelated to the rest of the deck.`,
  ];

  const unique: string[] = [];
  const shuffled = deterministicShuffle(candidates, sourcePage * 13 + normCorrect.length);
  for (const c of [...shuffled, ...neutralFallbacks]) {
    const trimmed = c.trim();
    if (
      trimmed &&
      trimmed.toLowerCase() !== normCorrect.toLowerCase() &&
      !unique.some((u) => u.toLowerCase() === trimmed.toLowerCase())
    ) {
      unique.push(trimmed);
    }
    if (unique.length === 3) break;
  }

  return unique;
}

export function selectSlidesForExam(
  pages: IndexedPage[],
  questionCount: number,
  scopeMode: "all_slides" | "slide_range",
  slideStart?: number | null,
  slideEnd?: number | null
): IndexedPage[] {
  const ordered = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  if (ordered.length === 0 || questionCount <= 0) return [];

  let pool = ordered;
  if (scopeMode === "slide_range") {
    const minP = ordered[0].pageNumber;
    const maxP = ordered[ordered.length - 1].pageNumber;
    const lo = Math.max(minP, Math.min(maxP, Math.floor(slideStart ?? minP)));
    const hi = Math.max(lo, Math.min(maxP, Math.floor(slideEnd ?? maxP)));
    const ranged = ordered.filter((p) => p.pageNumber >= lo && p.pageNumber <= hi);
    if (ranged.length > 0) pool = ranged;
  }

  // Strongly prefer slides that actually contain clean testable facts
  const withFacts = pool.filter((p) => !isNonTestableSlide(p) && extractTestableFacts(p).length > 0);
  if (withFacts.length > 0) {
    pool = withFacts;
  } else {
    const testable = pool.filter((p) => !isNonTestableSlide(p));
    if (testable.length > 0) pool = testable;
  }

  const chosen: IndexedPage[] = [];
  if (questionCount <= pool.length) {
    const step = pool.length / questionCount;
    for (let i = 0; i < questionCount; i++) {
      chosen.push(pool[Math.min(pool.length - 1, Math.floor(i * step))]);
    }
  } else {
    for (let i = 0; i < questionCount; i++) {
      chosen.push(pool[i % pool.length]);
    }
  }
  return chosen;
}
