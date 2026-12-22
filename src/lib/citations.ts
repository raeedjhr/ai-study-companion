export interface CitationExtraction {
  validPages: number[];
  invalidPages: number[];
  rawMatches: string[];
}

export type CitationSegment =
  | { type: "text"; text: string }
  | {
      type: "citation";
      raw: string;
      label: string;
      pageNumber: number;
      valid: boolean;
      kind: "slide" | "page";
    };

/**
 * Matches citation formats:
 * - [p. 3], [p.3], [p. 2, 4], [p. 2-4]
 * - [Page 3], [Pages 2-4]
 * - [Slide 3], [Slides 2-4], [Slide 2, 5]
 */
const CITATION_REGEX =
  /\[\s*(p\.?|page|pages|slide|slides)\s*(\d+(?:\s*(?:[-–]|,)\s*\d+)*)\s*\]/gi;

function expandPageNumbers(spec: string): number[] {
  const nums: number[] = [];
  const parts = spec.split(",");
  for (const part of parts) {
    const trimmed = part.trim();
    const rangeMatch = trimmed.match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      if (Number.isFinite(start) && Number.isFinite(end)) {
        const lo = Math.min(start, end);
        const hi = Math.max(start, end);
        const cap = Math.min(hi, lo + 80);
        for (let i = lo; i <= cap; i++) {
          nums.push(i);
        }
      }
    } else {
      const n = Number(trimmed);
      if (Number.isFinite(n)) nums.push(n);
    }
  }
  return nums;
}

export function extractCitations(
  text: string,
  maxPage: number
): CitationExtraction {
  const validSet = new Set<number>();
  const invalidSet = new Set<number>();
  const rawMatches: string[] = [];

  CITATION_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CITATION_REGEX.exec(text)) !== null) {
    rawMatches.push(match[0]);
    const pages = expandPageNumbers(match[2]);
    for (const p of pages) {
      if (p >= 1 && p <= maxPage) {
        validSet.add(p);
      } else {
        invalidSet.add(p);
      }
    }
  }

  return {
    validPages: Array.from(validSet).sort((a, b) => a - b),
    invalidPages: Array.from(invalidSet).sort((a, b) => a - b),
    rawMatches,
  };
}

/**
 * Splits text into plain text and interactive citation pill segments.
 * Multi-page citations like `[p. 2, 4]` or `[Slides 2-4]` expand into individual clickable pills.
 */
export function parseCitationSegments(
  text: string,
  maxPage?: number
): CitationSegment[] {
  const segments: CitationSegment[] = [];
  let lastIndex = 0;

  CITATION_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CITATION_REGEX.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        type: "text",
        text: text.slice(lastIndex, match.index),
      });
    }

    const prefix = match[1].toLowerCase();
    const kind: "slide" | "page" = prefix.startsWith("slide") ? "slide" : "page";
    const pages = expandPageNumbers(match[2]);

    if (pages.length === 1) {
      const p = pages[0];
      const valid = maxPage === undefined ? p >= 1 : p >= 1 && p <= maxPage;
      segments.push({
        type: "citation",
        raw: match[0],
        label: kind === "slide" ? `Slide ${p}` : `p. ${p}`,
        pageNumber: p,
        valid,
        kind,
      });
    } else {
      pages.forEach((p, idx) => {
        const valid = maxPage === undefined ? p >= 1 : p >= 1 && p <= maxPage;
        segments.push({
          type: "citation",
          raw: kind === "slide" ? `[Slide ${p}]` : `[p. ${p}]`,
          label: kind === "slide" ? `Slide ${p}` : `p. ${p}`,
          pageNumber: p,
          valid,
          kind,
        });
        if (idx < pages.length - 1) {
          segments.push({ type: "text", text: " " });
        }
      });
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({
      type: "text",
      text: text.slice(lastIndex),
    });
  }

  return segments;
}

export function formatCitation(
  pageNumber: number,
  sourceType?: "pdf" | "pptx" | "text"
): string {
  const num = Math.max(1, Math.floor(pageNumber));
  return sourceType === "pptx" ? `[Slide ${num}]` : `[p. ${num}]`;
}
