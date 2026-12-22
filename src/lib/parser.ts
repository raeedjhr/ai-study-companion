import JSZip from "jszip";
import pdfParse, { type PdfPageData } from "pdf-parse/lib/pdf-parse.js";
import { countWords, splitRawTextIntoPages, type IndexedPage } from "./chunker";

export interface ParsedDocument {
  title: string;
  sourceType: "pdf" | "pptx" | "text";
  fileName: string | null;
  pages: IndexedPage[];
  pageCount: number;
  wordCount: number;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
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
 * Extracts text strictly per-page (`pageNumber: 1..N`) from a PDF buffer.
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

  await pdfParse(buffer, { pagerender: renderPage });

  const pages: IndexedPage[] = [];
  for (let i = 0; i < pageTexts.length; i++) {
    const content = (pageTexts[i] ?? "").trim();
    if (content) {
      pages.push({
        pageNumber: i + 1,
        content,
        wordCount: countWords(content),
      });
    }
  }
  return pages;
}

/**
 * Extracts slide text strictly per-slide (`pageNumber: 1..N`) from a `.pptx` ZIP archive.
 */
export async function parsePptxBuffer(buffer: Buffer): Promise<IndexedPage[]> {
  const zip = await JSZip.loadAsync(buffer);
  const slideEntries = Object.keys(zip.files)
    .map((path) => {
      const m = path.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
      return m ? { path, index: Number(m[1]) } : null;
    })
    .filter((x): x is { path: string; index: number } => x !== null)
    .sort((a, b) => a.index - b.index);

  const pages: IndexedPage[] = [];

  for (const entry of slideEntries) {
    const xml = await zip.files[entry.path].async("text");
    // Preserve paragraph breaks between <a:p> blocks
    const paragraphMatches = xml.match(/<a:p\b[^>]*>[\s\S]*?<\/a:p>/gi) ?? [];
    const lines: string[] = [];

    for (const para of paragraphMatches) {
      const textMatches = para.match(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/gi) ?? [];
      const lineText = textMatches
        .map((tag) => decodeXmlEntities(tag.replace(/<[^>]+>/g, "")))
        .join("")
        .trim();
      if (lineText) {
        lines.push(lineText);
      }
    }

    const content = lines.join("\n").trim();
    if (content) {
      pages.push({
        pageNumber: entry.index,
        content,
        wordCount: countWords(content),
      });
    }
  }

  return pages;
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
