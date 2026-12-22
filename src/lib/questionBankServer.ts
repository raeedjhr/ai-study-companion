import { readFile } from "node:fs/promises";
import path from "node:path";
import type { CuratedLecturerQuestion, SubjectQuestionBank } from "./questionBank";

const SUBJECTS = ["ISP610", "ISP611", "ISP640", "ITT569", "STA416"] as const;

let cachedAll: Map<string, CuratedLecturerQuestion[]> | null = null;

function inferSubjectFromId(docId: string): string | null {
  const upper = docId.toUpperCase();
  for (const s of SUBJECTS) {
    if (upper.startsWith(`${s}-`)) return s;
  }
  return null;
}

async function loadAllCuratedBanks(): Promise<Map<string, CuratedLecturerQuestion[]>> {
  if (cachedAll) return cachedAll;
  const map = new Map<string, CuratedLecturerQuestion[]>();
  const baseDir = path.join(process.cwd(), "public", "data", "questions");
  await Promise.all(
    SUBJECTS.map(async (subject) => {
      try {
        const raw = await readFile(path.join(baseDir, `${subject}.json`), "utf8");
        const bank = JSON.parse(raw) as SubjectQuestionBank;
        for (const [docId, questions] of Object.entries(bank)) {
          if (Array.isArray(questions) && questions.length > 0) {
            map.set(docId, questions);
          }
        }
      } catch {
        // Missing bank file is non-fatal; server falls back cleanly.
      }
    })
  );
  cachedAll = map;
  return map;
}

/**
 * Looks up curated lecturer-authored questions for a document in full-stack demo mode.
 * Matches by exact documentId first, then by normalized title suffix if the DB doc uses a CUID.
 */
export async function getCuratedBankForDocument(
  docId: string,
  title?: string
): Promise<CuratedLecturerQuestion[]> {
  const exactSubject = inferSubjectFromId(docId);
  if (exactSubject) {
    try {
      const filePath = path.join(
        process.cwd(),
        "public",
        "data",
        "questions",
        `${exactSubject}.json`
      );
      const raw = await readFile(filePath, "utf8");
      const bank = JSON.parse(raw) as SubjectQuestionBank;
      if (bank[docId]?.length) return bank[docId];
    } catch {
      // fall through
    }
  }

  const all = await loadAllCuratedBanks();
  if (all.has(docId)) return all.get(docId)!;

  if (title) {
    const slug = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    if (slug.length >= 6) {
      for (const [key, questions] of all.entries()) {
        if (key.includes(slug) || slug.includes(key.replace(/^[a-z0-9]+-/, ""))) {
          return questions;
        }
      }
    }
  }

  return [];
}
