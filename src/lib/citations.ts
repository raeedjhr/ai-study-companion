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
    };

/**
 * Matches citation formats:
 * - [p. 3]
 * - [p.3]
 * - [p. 2, 4]
 * - [p. 2-4] or [p. 2–4]
 * - [Page 3] / [page 3]
 * - [Pages 2-4] / [Pages 2, 5]
 */
const CITATION_REGEX =
  /\[\s*(?:p\.?|page|pages)\s*(\d+(?:\s*(?:[-–]|,)\s*\d+)*)\s*\]/gi;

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
        // Guard against absurd ranges in malformed text
        const cap = Math.min(hi, lo + 50);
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
    const pages = expandPageNumbers(match[1]);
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
 * Multi-page citations like `[p. 2, 4]` expand into individual clickable pills.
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

    const pages = expandPageNumbers(match[1]);
    if (pages.length === 1) {
      const p = pages[0];
      const valid = maxPage === undefined ? p >= 1 : p >= 1 && p <= maxPage;
      segments.push({
        type: "citation",
        raw: match[0],
        label: `p. ${p}`,
        pageNumber: p,
        valid,
      });
    } else {
      pages.forEach((p, idx) => {
        const valid = maxPage === undefined ? p >= 1 : p >= 1 && p <= maxPage;
        segments.push({
          type: "citation",
          raw: `[p. ${p}]`,
          label: `p. ${p}`,
          pageNumber: p,
          valid,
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

export function formatCitation(pageNumber: number): string {
  return `[p. ${Math.max(1, Math.floor(pageNumber))}]`;
}
