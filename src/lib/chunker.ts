export interface IndexedPage {
  pageNumber: number;
  content: string;
  wordCount: number;
}

export interface PageChunk {
  pageNumber: number;
  chunkIndex: number;
  content: string;
  wordCount: number;
}

export interface RankedPage {
  pageNumber: number;
  content: string;
  score: number;
  matchedTerms: string[];
  excerpt: string;
}

const STOPWORDS = new Set([
  "a", "an", "the", "is", "are", "was", "were", "be", "been", "being",
  "have", "has", "had", "do", "does", "did", "will", "would", "shall", "should",
  "can", "could", "may", "might", "must", "and", "or", "but", "if", "then",
  "else", "when", "at", "by", "for", "with", "about", "against", "between",
  "into", "through", "during", "before", "after", "above", "below", "to",
  "from", "up", "down", "in", "out", "on", "off", "over", "under", "again",
  "further", "once", "here", "there", "where", "why", "how", "all", "any",
  "both", "each", "few", "more", "most", "other", "some", "such", "no", "nor",
  "not", "only", "own", "same", "so", "than", "too", "very", "s", "t", "just",
  "don", "now", "of", "this", "that", "these", "those", "it", "its", "what",
  "which", "who", "whom", "me", "my", "you", "your", "we", "our", "they", "their",
  "explain", "tell", "describe", "give", "show", "define", "mean", "does", "using",
  "used", "use", "like", "also", "many", "much", "well", "make", "made",
]);

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .map((t) => t.replace(/^-+|-+$/g, ""))
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

function normalizeSection(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Splits raw pasted notes or Markdown into virtual page-indexed sections (`pageNumber: 1..N`).
 * Priority:
 * 1. Explicit page markers (`--- page X ---`, `===`, `\f` form feeds)
 * 2. Markdown headings (`# `, `## `, `### `)
 * 3. Paragraph grouping capped at `maxCharsPerPage`
 */
export function splitRawTextIntoPages(
  rawText: string,
  maxCharsPerPage = 1400
): IndexedPage[] {
  const cleaned = rawText.replace(/\r\n/g, "\n").trim();
  if (!cleaned) return [];

  let rawSections: string[] = [];

  // 1. Explicit page breaks / form feeds / horizontal rules
  if (/(?:\f|^\s*---+\s*(?:page\s*\d+\s*---*)?$|^\s*===+\s*$)/im.test(cleaned)) {
    rawSections = cleaned
      .split(/\f|^\s*---+\s*(?:page\s*\d+\s*---*)?$|^\s*===+\s*$/im)
      .map(normalizeSection)
      .filter(Boolean);
  }
  // 2. Markdown headings
  else if (/^#{1,3}\s+/m.test(cleaned)) {
    rawSections = cleaned
      .split(/\n(?=#{1,3}\s+)/)
      .map(normalizeSection)
      .filter(Boolean);
  }
  // 3. Paragraph grouping
  else {
    const paragraphs = cleaned
      .split(/\n{2,}/)
      .map(normalizeSection)
      .filter(Boolean);
    let buffer = "";
    for (const para of paragraphs) {
      if (!buffer) {
        buffer = para;
      } else if (buffer.length + 2 + para.length <= maxCharsPerPage) {
        buffer = `${buffer}\n\n${para}`;
      } else {
        rawSections.push(buffer);
        buffer = para;
      }
    }
    if (buffer) rawSections.push(buffer);
  }

  // Sub-split any overly long individual section while keeping logical order
  const finalSections: string[] = [];
  for (const sec of rawSections) {
    if (sec.length <= maxCharsPerPage * 1.4) {
      finalSections.push(sec);
    } else {
      const paras = sec.split(/\n{2,}/).filter(Boolean);
      let buf = "";
      for (const p of paras) {
        if (!buf) {
          buf = p;
        } else if (buf.length + 2 + p.length <= maxCharsPerPage) {
          buf = `${buf}\n\n${p}`;
        } else {
          finalSections.push(buf);
          buf = p;
        }
      }
      if (buf) finalSections.push(buf);
    }
  }

  return finalSections.map((content, idx) => ({
    pageNumber: idx + 1,
    content,
    wordCount: countWords(content),
  }));
}

/**
 * Splits long pages into overlapping retrieval chunks while STRICTLY preserving
 * each page's exact `pageNumber`. Never merges text from two different pages.
 */
export function chunkDocumentPages(
  pages: Array<{ pageNumber: number; content: string }>,
  options: { maxChunkChars?: number; overlapChars?: number } = {}
): PageChunk[] {
  const maxChunkChars = options.maxChunkChars ?? 900;
  const overlapChars = Math.min(options.overlapChars ?? 100, Math.floor(maxChunkChars / 3));
  const chunks: PageChunk[] = [];

  for (const page of pages) {
    const text = page.content.trim();
    if (!text) continue;

    if (text.length <= maxChunkChars) {
      chunks.push({
        pageNumber: page.pageNumber,
        chunkIndex: 0,
        content: text,
        wordCount: countWords(text),
      });
      continue;
    }

    let start = 0;
    let chunkIndex = 0;
    while (start < text.length) {
      let end = Math.min(text.length, start + maxChunkChars);
      if (end < text.length) {
        // Prefer breaking at paragraph, sentence, or space boundary
        const paraBreak = text.lastIndexOf("\n\n", end);
        const sentenceBreak = text.lastIndexOf(". ", end);
        const spaceBreak = text.lastIndexOf(" ", end);
        const minBreak = start + Math.floor(maxChunkChars * 0.5);
        if (paraBreak > minBreak) {
          end = paraBreak;
        } else if (sentenceBreak > minBreak) {
          end = sentenceBreak + 1;
        } else if (spaceBreak > minBreak) {
          end = spaceBreak;
        }
      }

      const slice = text.slice(start, end).trim();
      if (slice) {
        chunks.push({
          pageNumber: page.pageNumber,
          chunkIndex,
          content: slice,
          wordCount: countWords(slice),
        });
        chunkIndex += 1;
      }

      if (end >= text.length) break;
      start = Math.max(start + 1, end - overlapChars);
    }
  }

  return chunks;
}

function buildExcerpt(content: string, terms: string[], maxLen = 280): string {
  const cleaned = content.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLen) return cleaned;
  const lower = cleaned.toLowerCase();
  let bestPos = 0;
  for (const term of terms) {
    const pos = lower.indexOf(term.toLowerCase());
    if (pos !== -1) {
      bestPos = Math.max(0, pos - 60);
      break;
    }
  }
  const slice = cleaned.slice(bestPos, bestPos + maxLen).trim();
  const prefix = bestPos > 0 ? "…" : "";
  const suffix = bestPos + maxLen < cleaned.length ? "…" : "";
  return `${prefix}${slice}${suffix}`;
}

/**
 * Ranks document pages using Okapi BM25 scoring with stopword filtering.
 */
export function rankPagesByQuery(
  pages: Array<{ pageNumber: number; content: string }>,
  query: string,
  topK = 4
): RankedPage[] {
  const queryTerms = Array.from(new Set(tokenize(query)));
  if (queryTerms.length === 0 || pages.length === 0) return [];

  const k1 = 1.5;
  const b = 0.75;

  const docs = pages.map((p) => {
    const tokens = tokenize(p.content);
    const freq = new Map<string, number>();
    for (const tok of tokens) {
      freq.set(tok, (freq.get(tok) ?? 0) + 1);
    }
    return {
      pageNumber: p.pageNumber,
      content: p.content,
      length: tokens.length || 1,
      freq,
    };
  });

  const avgdl = docs.reduce((sum, d) => sum + d.length, 0) / docs.length;
  const N = docs.length;

  const df = new Map<string, number>();
  for (const term of queryTerms) {
    let count = 0;
    for (const d of docs) {
      // Exact or prefix match for inflected words (e.g., "overfit" vs "overfitting")
      const hit =
        d.freq.has(term) ||
        (term.length >= 4 &&
          Array.from(d.freq.keys()).some((k) => k.startsWith(term) || term.startsWith(k)));
      if (hit) count += 1;
    }
    df.set(term, count);
  }

  const scored: RankedPage[] = [];
  for (const d of docs) {
    let score = 0;
    const matchedTerms: string[] = [];

    for (const term of queryTerms) {
      let tf = d.freq.get(term) ?? 0;
      if (tf === 0 && term.length >= 4) {
        for (const [tok, count] of d.freq.entries()) {
          if (tok.startsWith(term) || (tok.length >= 4 && term.startsWith(tok))) {
            tf += count * 0.7;
          }
        }
      }
      if (tf <= 0) continue;
      matchedTerms.push(term);

      const docFreq = df.get(term) ?? 0;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      const numerator = tf * (k1 + 1);
      const denominator = tf + k1 * (1 - b + (b * d.length) / avgdl);
      score += idf * (numerator / denominator);
    }

    if (score > 0) {
      scored.push({
        pageNumber: d.pageNumber,
        content: d.content,
        score: Number(score.toFixed(4)),
        matchedTerms,
        excerpt: buildExcerpt(d.content, matchedTerms),
      });
    }
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, topK);
}
