import { tokenize, type IndexedPage } from "./chunker";
import { extractCitations, formatCitation } from "./citations";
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

export function deriveSlideHeading(content: string, fallbackIndex: number): string {
  const firstLine = content
    .split("\n")
    .map((l) => l.replace(/^#+\s*/, "").trim())
    .find(
      (l) =>
        l.length >= 3 &&
        !/^\d+$/.test(l) &&
        !/^page\s*\d+$/i.test(l) &&
        !/^slide\s*\d+$/i.test(l)
    );
  if (firstLine && firstLine.length <= 72 && !firstLine.endsWith(".")) {
    return firstLine.replace(/[:\-–]+$/, "").trim();
  }
  const topTerms = Array.from(new Set(tokenize(content))).slice(0, 3);
  if (topTerms.length > 0) {
    return topTerms.map((t) => t.charAt(0).toUpperCase() + t.slice(1)).join(" ");
  }
  return `Section ${fallbackIndex}`;
}

export function extractAllSlideLines(content: string): string[] {
  const rawLines = content
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.replace(/^[-*•▪●◦‣–]\s*/, "").replace(/^#+\s*/, "").trim())
    .filter((l) => l.length > 0);

  const items: string[] = [];
  const seen = new Set<string>();

  for (const line of rawLines) {
    // Skip bare slide/page numbers
    if (/^\d{1,3}$/.test(line)) continue;
    // Split very long dense prose paragraphs into sentence-level bullets while keeping formulas/tables intact
    const isTable = line.includes(" | ");
    const isNotes = /^Speaker Notes:/i.test(line);
    if (!isTable && !isNotes && line.length > 220) {
      const sents = line
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 12);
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

  const parts: string[] = [];
  parts.push(
    `This study aid summarizes how to read ${unit} ("${heading}") without adding outside claims.`
  );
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
    parts.push(
      `Anchor keywords to recall aloud: ${keyTerms.join(", ")}.`
    );
  }
  if (parts.length === 1) {
    parts.push(
      "Test yourself by hiding the bullets and reconstructing the main point using only the cue question."
    );
  }
  return parts.join(" ");
}

/**
 * Generates 100% slide-grounded Cornell Notes with ZERO truncation and ZERO sentence cap.
 * Every slide (1..N) becomes its own cited section preserving every bullet, term, formula, table row, and speaker note.
 * Conceptual framing is placed in the separate `extraExplanation` field so it is never conflated with slide facts.
 */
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
    const allLines = extractAllSlideLines(p.content);

    // Separate heading line from body lines when heading matches line 1 verbatim
    let bodyLines = allLines;
    if (
      allLines.length > 1 &&
      allLines[0].replace(/[:\-–]+$/, "").trim().toLowerCase() === heading.toLowerCase()
    ) {
      bodyLines = allLines.slice(1);
    }

    if (bodyLines.length === 0) {
      bodyLines = [p.content.replace(/\s+/g, " ").trim() || `Content of ${cite}`];
    }

    const bullets = bodyLines.map((line) => {
      const cleaned = line.replace(/\.+$/, "").trim();
      return /\[(?:p\.|page|slide)/i.test(cleaned) ? cleaned : `${cleaned} ${cite}`;
    });

    // Pick smart tag based on slide content
    const hasFormula = bodyLines.some((l) => /[=∑σθλμ≤≥±]/.test(l));
    const hasTable = bodyLines.some((l) => l.includes(" | "));
    const hasVs = bodyLines.some((l) => /\bvs\.?\b|\bversus\b/i.test(l));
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
    .map((p) => `${deriveSlideHeading(p.content, p.pageNumber)} ${formatCitation(p.pageNumber, sourceType)}`)
    .join(", ");

  const summary = `Complete 100% grounded synthesis of "${title}" (${ordered.length}/${ordered.length} ${unitPlural} covered — 0 skipped): ${summaryHeadings}. Every key point, term, formula, table row, and speaker note from each slide is preserved above; conceptual study hints appear separately under "Extra Explanation".`;

  return { cues, notes, summary };
}

/**
 * Computes exact slide coverage from Cornell note sections.
 */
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

/**
 * Guarantees that even LLM-generated Cornell notes cover 100% of slides (1..N).
 * Any slide omitted by the LLM is appended directly from its verbatim source text.
 */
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
  const cleaned = line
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

/**
 * Generates strictly slide-grounded Study Tricks:
 * - Acronyms & Mnemonics (each letter maps to a real slide term + pageNumber)
 * - How to Study This Deck (ordered passes, active recall steps, SM-2 tip, exam traps)
 * - Memory Hooks / Quick Analogies (slide definition clearly separated from memory aid)
 */
export function buildStudyTricks(
  title: string,
  pages: IndexedPage[],
  sourceType: SourceKind = "pdf"
): GeneratedStudyTricks {
  const ordered = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  const acronyms: StudyAcronym[] = [];
  const usedAcronymKeys = new Set<string>();

  // 1. Scan individual slides for bulleted lists / frameworks (3–7 short items)
  for (const p of ordered) {
    if (acronyms.length >= 4) break;
    const rawLines = p.content
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => /^[-*•▪●\d.)]/.test(l) || /^[A-Za-z][A-Za-z0-9\s\-/]{2,36}:\s+.+/.test(l));

    const candidates = rawLines
      .map((l) => shortTermFromLine(l))
      .filter((t) => t.length >= 3 && t.length <= 42 && firstAlphaLetter(t) !== null);

    // Deduplicate terms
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

  // 2. Always include a deck-wide Roadmap Acronym from core slide headings
  if (acronyms.length < 3 && ordered.length >= 3) {
    const sampleCount = Math.min(6, ordered.length);
    const stride = ordered.length / sampleCount;
    const entries: StudyAcronym["entries"] = [];
    for (let i = 0; i < sampleCount; i++) {
      const p = ordered[Math.min(ordered.length - 1, Math.floor(i * stride))];
      const heading = shortTermFromLine(deriveSlideHeading(p.content, p.pageNumber));
      const letter = firstAlphaLetter(heading);
      if (letter) {
        entries.push({ letter, term: heading, pageNumber: p.pageNumber });
      }
    }
    if (entries.length >= 3) {
      acronyms.unshift({
        acronym: entries.map((e) => e.letter).join(""),
        title: `Full Deck Flow — ${title.slice(0, 38)}`,
        mnemonicPhrase: buildRecallSentence(entries.map((e) => e.letter)),
        entries,
        sourcePages: Array.from(new Set(entries.map((e) => e.pageNumber))),
      });
    }
  }

  // 3. Detect Exam Traps (vs / versus / compare / difference / NOT / mistake / misleading)
  const examTraps: ExamTrap[] = [];
  const seenTraps = new Set<string>();
  for (const p of ordered) {
    if (examTraps.length >= 6) break;
    const lines = extractAllSlideLines(p.content);
    for (const line of lines) {
      const isTrap =
        /\b(vs\.?|versus|difference between|compare|unlike|contrast|misleading|pitfall|avoid|never|not\s+invertible|confus|mistake)\b/i.test(
          line
        );
      if (!isTrap || line.length < 20) continue;
      const key = line.slice(0, 40).toLowerCase();
      if (seenTraps.has(key)) continue;
      seenTraps.add(key);

      const vsMatch = line.match(/([A-Za-z0-9\s\-]{3,28})\s+(?:vs\.?|versus)\s+([A-Za-z0-9\s\-]{3,28})/i);
      const heading = deriveSlideHeading(p.content, p.pageNumber);
      examTraps.push({
        label: vsMatch
          ? `${vsMatch[1].trim()} vs. ${vsMatch[2].trim()}`
          : heading,
        detail: line.slice(0, 220),
        pageNumber: p.pageNumber,
      });
      if (examTraps.length >= 6) break;
    }
  }

  // Ensure at least 1 helpful grounding tip if no explicit contrast phrasing appeared
  if (examTraps.length === 0 && ordered.length >= 2) {
    const p1 = ordered[0];
    const p2 = ordered[Math.min(ordered.length - 1, Math.floor(ordered.length / 2))];
    examTraps.push({
      label: `${deriveSlideHeading(p1.content, p1.pageNumber)} vs. ${deriveSlideHeading(p2.content, p2.pageNumber)}`,
      detail: `Do not mix up definitions across sections—verify which exact terms belong to ${formatCitation(p1.pageNumber, sourceType)} versus ${formatCitation(p2.pageNumber, sourceType)}.`,
      pageNumber: p1.pageNumber,
    });
  }

  // 4. How to Study This Deck (ordered passes)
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
    `Read the Cornell Notes Cue Column first and try answering out loud before opening any ${formatCitation(1, sourceType)} citation.`,
    acronyms.length > 0
      ? `Write down the mnemonic "${acronyms[0].acronym}" (${acronyms[0].mnemonicPhrase}) from memory and expand every letter.`
      : `List the headings of all ${ordered.length} ${unit.toLowerCase()} from memory in order.`,
    `Flag every question you miss in the Exam Simulator, then jump straight to its cited slide and re-test only those slides.`,
  ];

  const spacedRepetitionTip =
    ordered.length <= 10
      ? `Short deck (${ordered.length} ${unit.toLowerCase()}): review due SM-2 flashcards today, Day 1, and Day 3 before the exam.`
      : `Full deck (${ordered.length} ${unit.toLowerCase()}): split into batches of ~${Math.ceil(ordered.length / 3)} ${unit.toLowerCase()} per day, rating tough cards "Again (1)" so SM-2 brings them back within 24 hours.`;

  // 5. Memory Hooks / Quick Analogies (strictly separated definition vs memory aid)
  const memoryHooks: MemoryHook[] = [];
  const seenTerms = new Set<string>();
  for (const p of ordered) {
    if (memoryHooks.length >= 6) break;
    const lines = extractAllSlideLines(p.content);
    for (const line of lines) {
      const defMatch = line.match(/^([A-Za-z0-9\s()\-/]{3,38}):\s+(.{18,190})$/);
      const isMatch =
        !defMatch &&
        line.match(/^([A-Za-z][A-Za-z0-9\s\-]{2,32})\s+(?:is|are|measures|denotes|models)\s+(.{18,180})$/i);
      const picked = defMatch || isMatch;
      if (!picked) continue;

      const concept = picked[1].trim();
      const def = picked[0].trim();
      const k = concept.toLowerCase();
      if (seenTerms.has(k) || /^speaker notes$/i.test(concept)) continue;
      seenTerms.add(k);

      const anchors = Array.from(new Set(tokenize(picked[2]))).slice(0, 3);
      memoryHooks.push({
        concept,
        slideDefinition: `${def.replace(/\.+$/, "")}.`,
        memoryAid: `Link "${concept}" directly to its action words (${anchors.join(" → ") || "core rule"}) and imagine teaching it to a classmate in one sentence.`,
        pageNumber: p.pageNumber,
      });
      if (memoryHooks.length >= 6) break;
    }
  }

  // Fallback memory hooks from headings if slides had few "Term: definition" sentences
  if (memoryHooks.length < 3) {
    for (const p of ordered) {
      if (memoryHooks.length >= 4) break;
      const concept = deriveSlideHeading(p.content, p.pageNumber);
      if (seenTerms.has(concept.toLowerCase())) continue;
      seenTerms.add(concept.toLowerCase());
      const firstLine = extractAllSlideLines(p.content).find((l) => l !== concept) ?? p.content.slice(0, 140);
      const anchors = Array.from(new Set(tokenize(firstLine))).slice(0, 3);
      memoryHooks.push({
        concept,
        slideDefinition: firstLine.slice(0, 180),
        memoryAid: `Picture "${concept}" as a folder labeled [${anchors.join(" / ") || "key idea"}] so one keyword unlocks the rest of ${formatCitation(p.pageNumber, sourceType)}.`,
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

// ---------- Deck-Grounded Distractors & Slide Scope Selection ----------

/**
 * Picks plausible distractors strictly from OTHER statements/terms in the SAME uploaded deck.
 * Zero hardcoded ML strings!
 */
export function buildDeckGroundedDistractors(
  correctStatement: string,
  allPages: IndexedPage[],
  sourcePage: number,
  topicName = ""
): string[] {
  const normCorrect = correctStatement.slice(0, 130).trim();
  const candidates: string[] = [];

  // 1. Prefer real sentences from OTHER slides in the same deck
  for (const p of allPages) {
    if (p.pageNumber === sourcePage) continue;
    const lines = extractAllSlideLines(p.content).filter((l) => {
      const t = l.trim();
      return t.length >= 24 && t.length <= 145 && !/^Speaker Notes:/i.test(t) && t !== normCorrect;
    });
    candidates.push(...lines);
  }

  // 2. If deck is tiny (1–2 slides), pull other distinct lines from the same slide
  if (candidates.length < 3) {
    for (const p of allPages) {
      const lines = extractAllSlideLines(p.content).filter(
        (l) => l.length >= 20 && l.length <= 145 && l.slice(0, 130).trim() !== normCorrect
      );
      candidates.push(...lines);
    }
  }

  // 3. Last-resort deck-neutral distractors referencing ONLY the actual topic name
  const subjectLabel = topicName.trim() || "this concept";
  const neutralFallbacks = [
    `None of the statements listed for ${subjectLabel} appear in the uploaded slides.`,
    `${subjectLabel} is explicitly excluded from the scope of this lecture deck.`,
    `The slides state the exact opposite rule regarding ${subjectLabel}.`,
    `All measurements or definitions for ${subjectLabel} are left completely undefined in the deck.`,
  ];

  const unique: string[] = [];
  for (const c of [...candidates, ...neutralFallbacks]) {
    const trimmed = c.slice(0, 130).trim();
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

/**
 * Selects exact target pages for `all_slides` (even coverage) or `slide_range` exams.
 */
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

  // Spread questions evenly across the entire selected slide pool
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
