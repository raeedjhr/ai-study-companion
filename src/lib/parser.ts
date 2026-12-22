import pdfParse, { type PdfPageData } from "pdf-parse/lib/pdf-parse.js";
import { countWords, splitRawTextIntoPages, type IndexedPage } from "./chunker";
import { parsePptxData } from "./pptxParser";

export interface ParsedDocument {
  title: string;
  sourceType: "pdf" | "pptx" | "text";
  fileName: string | null;
  pages: IndexedPage[];
  pageCount: number;
  wordCount: number;
}

function titleFromFileName(fileName: string): string {
  return (
    fileName
      .replace(/\.[^.]+$/, "")
      .replace(/[_-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim() || "Untitled Lecture"
  );
}

/**
 * Extracts text strictly per-page (`pageNumber: 1..numpages`) from a PDF buffer.
 * Preserves blank/image-only pages with a placeholder so page numbers never shift or drop.
 */
export async function parsePdfBuffer(buffer: Buffer): Promise<IndexedPage[]> {
  const pageTexts: string[] = [];

  const renderPage = async (pageData: PdfPageData): Promise<string> => {
    const textContent = await pageData.getTextContent({
      normalizeWhitespace: true,
      disableCombineTextItems: false,
    });
    let lastY: number | undefined;
    let text = "";
    for (const item of textContent.items) {
      const str = item.str ?? "";
      const currentY = item.transform?.[5];
      if (lastY !== undefined && currentY !== undefined && Math.abs(currentY - lastY) > 2) {
        text += "\n";
      } else if (text && str && !text.endsWith(" ") && !text.endsWith("\n")) {
        text += " ";
      }
      text += str;
      lastY = currentY;
    }
    const cleaned = text.replace(/\n{3,}/g, "\n\n").trim();
    pageTexts[pageData.pageIndex] = cleaned;
    return cleaned;
  };

  const result = await pdfParse(buffer, { pagerender: renderPage });
  const totalPages = Math.max(result.numpages || 0, pageTexts.length);
  const pages: IndexedPage[] = [];

  for (let i = 0; i < totalPages; i++) {
    const raw = (pageTexts[i] ?? "").trim();
    const content = raw || `[Visual / Scanned Page ${i + 1} — no extractable text]`;
    pages.push({
      pageNumber: i + 1,
      content,
      wordCount: countWords(content),
    });
  }
  return pages;
}

/**
 * Extracts slide text strictly per-slide (`pageNumber: 1..N`) from a `.pptx` buffer,
 * including titles, bullets, tables, and speaker notes with zero dropped slides.
 */
export async function parsePptxBuffer(buffer: Buffer): Promise<IndexedPage[]> {
  return parsePptxData(buffer);
}

export async function parseDocumentInput(input: {
  title?: string;
  fileName?: string;
  buffer?: Buffer;
  rawText?: string;
}): Promise<ParsedDocument> {
  if (input.rawText && input.rawText.trim()) {
    const pages = splitRawTextIntoPages(input.rawText);
    if (pages.length === 0) {
      throw new Error("Could not extract any readable text from the pasted notes.");
    }
    const wordCount = pages.reduce((sum, p) => sum + p.wordCount, 0);
    return {
      title: input.title?.trim() || "Pasted Lecture Notes",
      sourceType: "text",
      fileName: input.fileName ?? null,
      pages,
      pageCount: pages.length,
      wordCount,
    };
  }

  if (!input.buffer || !input.fileName) {
    throw new Error("Provide either a supported file (.pdf, .pptx, .txt, .md) or pasted notes.");
  }

  const ext = input.fileName.toLowerCase().split(".").pop() ?? "";
  let pages: IndexedPage[] = [];
  let sourceType: "pdf" | "pptx" | "text" = "text";

  if (ext === "pdf") {
    sourceType = "pdf";
    pages = await parsePdfBuffer(input.buffer);
  } else if (ext === "pptx") {
    sourceType = "pptx";
    pages = await parsePptxBuffer(input.buffer);
  } else if (ext === "txt" || ext === "md") {
    sourceType = "text";
    pages = splitRawTextIntoPages(input.buffer.toString("utf-8"));
  } else {
    throw new Error(`Unsupported file type ".${ext}". Please upload .pdf, .pptx, .txt, or .md.`);
  }

  if (pages.length === 0) {
    throw new Error("No extractable text found in the uploaded file.");
  }

  const wordCount = pages.reduce((sum, p) => sum + p.wordCount, 0);

  return {
    title: input.title?.trim() || titleFromFileName(input.fileName),
    sourceType,
    fileName: input.fileName,
    pages,
    pageCount: pages.length,
    wordCount,
  };
}
