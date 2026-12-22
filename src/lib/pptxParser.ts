import JSZip from "jszip";
import { countWords, type IndexedPage } from "./chunker";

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

function normalizeTargetPath(baseDir: string, target: string): string {
  if (target.startsWith("/")) return target.replace(/^\/+/, "");
  const parts = `${baseDir}/${target}`.split("/");
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") stack.pop();
    else stack.push(part);
  }
  return stack.join("/");
}

function extractParagraphText(xmlFragment: string): string[] {
  const paragraphMatches = xmlFragment.match(/<a:p\b[^>]*>[\s\S]*?<\/a:p>/gi) ?? [];
  const lines: string[] = [];
  for (const para of paragraphMatches) {
    const textMatches = para.match(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/gi) ?? [];
    const lineText = textMatches
      .map((tag) => decodeXmlEntities(tag.replace(/<[^>]+>/g, "")))
      .join("")
      .replace(/[ \t]+/g, " ")
      .trim();
    if (lineText) {
      lines.push(lineText);
    }
  }
  return lines;
}

function extractTablesFromXml(xml: string): { tableLines: string[]; xmlWithoutTables: string } {
  const tableLines: string[] = [];
  const xmlWithoutTables = xml.replace(/<a:tbl\b[^>]*>[\s\S]*?<\/a:tbl>/gi, (tbl) => {
    const rows = tbl.match(/<a:tr\b[^>]*>[\s\S]*?<\/a:tr>/gi) ?? [];
    for (const row of rows) {
      const cells = row.match(/<a:tc\b[^>]*>[\s\S]*?<\/a:tc>/gi) ?? [];
      const cellTexts = cells
        .map((tc) => extractParagraphText(tc).join(" ").trim())
        .filter((t) => t.length > 0);
      if (cellTexts.length > 0) {
        tableLines.push(cellTexts.join(" | "));
      }
    }
    return "";
  });
  return { tableLines, xmlWithoutTables };
}

function extractTitleAndBody(xmlWithoutTables: string): { titleLines: string[]; bodyLines: string[] } {
  const titleLines: string[] = [];
  const bodyLines: string[] = [];
  const shapes = xmlWithoutTables.match(/<p:sp\b[^>]*>[\s\S]*?<\/p:sp>/gi) ?? [];

  if (shapes.length === 0) {
    return { titleLines: [], bodyLines: extractParagraphText(xmlWithoutTables) };
  }

  for (const sp of shapes) {
    const isTitle = /<p:ph\b[^>]*type="(?:title|ctrTitle)"/i.test(sp);
    const paras = extractParagraphText(sp);
    if (paras.length === 0) continue;
    if (isTitle) {
      titleLines.push(...paras);
    } else {
      bodyLines.push(...paras);
    }
  }

  // Fallback for any <a:t> text outside <p:sp> (e.g., grouped graphics / SmartArt refs)
  const remainder = xmlWithoutTables.replace(/<p:sp\b[^>]*>[\s\S]*?<\/p:sp>/gi, "");
  const extraLines = extractParagraphText(remainder);
  for (const line of extraLines) {
    if (!titleLines.includes(line) && !bodyLines.includes(line)) {
      bodyLines.push(line);
    }
  }

  return { titleLines, bodyLines };
}

async function resolveOrderedSlidePaths(zip: JSZip): Promise<string[]> {
  const presFile = zip.files["ppt/presentation.xml"];
  const relsFile = zip.files["ppt/_rels/presentation.xml.rels"];

  if (presFile && relsFile) {
    try {
      const presXml = await presFile.async("text");
      const relsXml = await relsFile.async("text");

      const relMap = new Map<string, string>();
      const relRegex = /<Relationship\b[^>]*>/gi;
      let match: RegExpExecArray | null;
      while ((match = relRegex.exec(relsXml)) !== null) {
        const tag = match[0];
        const idMatch = tag.match(/\bId="([^"]+)"/i);
        const targetMatch = tag.match(/\bTarget="([^"]+)"/i);
        if (idMatch && targetMatch) {
          relMap.set(idMatch[1], normalizeTargetPath("ppt", targetMatch[1]));
        }
      }

      const ordered: string[] = [];
      const sldIdRegex = /<p:sldId\b[^>]*r:id="([^"]+)"[^>]*\/?>/gi;
      while ((match = sldIdRegex.exec(presXml)) !== null) {
        const target = relMap.get(match[1]);
        if (target && zip.files[target] && !ordered.includes(target)) {
          ordered.push(target);
        }
      }

      if (ordered.length > 0) {
        return ordered;
      }
    } catch {
      // fall through to numeric slide filename order
    }
  }

  return Object.keys(zip.files)
    .map((p) => {
      const m = p.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
      return m ? { path: p, index: Number(m[1]) } : null;
    })
    .filter((x): x is { path: string; index: number } => x !== null)
    .sort((a, b) => a.index - b.index)
    .map((x) => x.path);
}

async function extractSpeakerNotes(zip: JSZip, slidePath: string): Promise<string[]> {
  const fileName = slidePath.split("/").pop();
  if (!fileName) return [];
  const relsPath = `ppt/slides/_rels/${fileName}.rels`;
  const relsFile = zip.files[relsPath];
  if (!relsFile) return [];

  try {
    const relsXml = await relsFile.async("text");
    const relRegex = /<Relationship\b[^>]*>/gi;
    let match: RegExpExecArray | null;
    while ((match = relRegex.exec(relsXml)) !== null) {
      const tag = match[0];
      if (!/notesSlide/i.test(tag)) continue;
      const targetMatch = tag.match(/\bTarget="([^"]+)"/i);
      if (!targetMatch) continue;
      const notesPath = normalizeTargetPath("ppt/slides", targetMatch[1]);
      const notesFile = zip.files[notesPath];
      if (!notesFile) continue;
      const notesXml = await notesFile.async("text");
      // Exclude slide number placeholder shapes
      const cleanedXml = notesXml.replace(
        /<p:sp\b[^>]*>[\s\S]*?<p:ph\b[^>]*type="sldNum"[\s\S]*?<\/p:sp>/gi,
        ""
      );
      const lines = extractParagraphText(cleanedXml).filter(
        (l) => !/^\d+$/.test(l)
      );
      if (lines.length > 0) {
        return lines;
      }
    }
  } catch {
    // ignore malformed notes rels
  }
  return [];
}

/**
 * Browser- and Node-compatible PPTX parser.
 * Extracts EVERY slide in presentation order (`pageNumber: 1..N`) with zero dropped slides:
 * - Slide titles
 * - Body text & bullets
 * - Table rows (formatted `col1 | col2 | ...`)
 * - Speaker notes (`Speaker Notes: ...`)
 */
export async function parsePptxData(
  data: Buffer | ArrayBuffer | Uint8Array
): Promise<IndexedPage[]> {
  const zip = await JSZip.loadAsync(data);
  const slidePaths = await resolveOrderedSlidePaths(zip);
  const pages: IndexedPage[] = [];

  for (let i = 0; i < slidePaths.length; i++) {
    const slidePath = slidePaths[i];
    const xml = await zip.files[slidePath].async("text");

    const { tableLines, xmlWithoutTables } = extractTablesFromXml(xml);
    const { titleLines, bodyLines } = extractTitleAndBody(xmlWithoutTables);
    const noteLines = await extractSpeakerNotes(zip, slidePath);

    const sections: string[] = [];
    if (titleLines.length > 0) {
      sections.push(titleLines.join(" "));
    }
    if (bodyLines.length > 0) {
      sections.push(bodyLines.join("\n"));
    }
    if (tableLines.length > 0) {
      sections.push(`Table:\n${tableLines.join("\n")}`);
    }
    if (noteLines.length > 0) {
      sections.push(`Speaker Notes: ${noteLines.join(" ")}`);
    }

    const content =
      sections.join("\n\n").trim() ||
      `[Visual / Diagram Slide ${i + 1} — no extractable body text]`;

    pages.push({
      pageNumber: i + 1,
      content,
      wordCount: countWords(content),
    });
  }

  return pages;
}
