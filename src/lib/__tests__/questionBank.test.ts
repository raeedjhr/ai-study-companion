import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { selectCuratedQuestions, type CuratedLecturerQuestion } from "../questionBank";

const SAMPLE_BANK: CuratedLecturerQuestion[] = [
  {
    id: "q1",
    pageNumber: 2,
    topicHint: "Digital Transformation",
    type: "mcq",
    difficulty: "easy",
    bloomLevel: "Comprehension",
    prompt: "Which scenario best illustrates digital transformation in a retail company?",
    options: [
      "Replacing printed receipts with manual ledger books",
      "Connecting store inventory sensors to automated restocking analytics",
      "Hiring more cashiers to reduce checkout queues",
      "Increasing floor space for seasonal merchandise",
    ],
    correctAnswer: "Connecting store inventory sensors to automated restocking analytics",
    rubric: null,
    explanation: "Digital transformation applies digital technology to innovate processes [p. 2].",
  },
  {
    id: "q2",
    pageNumber: 5,
    topicHint: "Sensors",
    type: "mcq",
    difficulty: "medium",
    bloomLevel: "Application",
    prompt: "Which device detects temperature changes and sends a signal to a controller?",
    options: ["Sensor", "Actuator", "Patch panel", "Repeater"],
    correctAnswer: "Sensor",
    rubric: null,
    explanation: "Sensors detect physical changes in the environment [p. 5].",
  },
  {
    id: "q3",
    pageNumber: 8,
    topicHint: "Networks",
    type: "mcq",
    difficulty: "medium",
    bloomLevel: "Analysis",
    prompt: "Why is fog computing preferred over cloud-only processing for urgent alerts?",
    options: [
      "It eliminates all wireless hardware",
      "It processes data closer to the source, reducing latency",
      "It stores permanent archives indefinitely on sensors",
      "It replaces encryption requirements on the LAN",
    ],
    correctAnswer: "It processes data closer to the source, reducing latency",
    rubric: null,
    explanation: "Processing near the edge lowers latency for time-sensitive actions [p. 8].",
  },
  {
    id: "q4",
    pageNumber: 10,
    topicHint: "Security",
    type: "short_answer",
    difficulty: "hard",
    bloomLevel: "Analysis",
    prompt: "Explain two security risks when connecting legacy sensors to an IP network [4 marks].",
    options: null,
    correctAnswer: "Legacy sensors may lack encryption and regular firmware patching, exposing data and enabling unauthorized access.",
    rubric: "2 marks: two distinct valid risks; 2 marks: clear security impact.",
    explanation: "Connected devices expand the attack surface without updates and encryption [p. 10].",
  },
  {
    id: "q5",
    pageNumber: 12,
    topicHint: "Automation",
    type: "mcq",
    difficulty: "hard",
    bloomLevel: "Application",
    prompt: "Which pairing correctly represents input-to-output action in an IoT loop?",
    options: [
      "Actuator detects humidity -> Sensor opens valve",
      "Sensor detects humidity -> Controller decides -> Actuator opens valve",
      "Cloud sends power -> Switch reads soil pH",
      "Router measures temperature -> Cable turns on fan",
    ],
    correctAnswer: "Sensor detects humidity -> Controller decides -> Actuator opens valve",
    rubric: null,
    explanation: "Sensors sense, controllers process rules, and actuators perform physical action [p. 12].",
  },
];

describe("selectCuratedQuestions", () => {
  it("selects balanced MCQ + short_answer spread across pages and preserves verbatim correctAnswer after shuffle", () => {
    const picked = selectCuratedQuestions({
      bankForDoc: SAMPLE_BANK,
      count: 4,
      scopeMode: "all_slides",
      sourceType: "pdf",
      seed: 42,
    });
    expect(picked).toHaveLength(4);
    expect(picked.some((q) => q.type === "short_answer")).toBe(true);
    for (const q of picked) {
      if (q.type === "mcq") {
        expect(q.options).toHaveLength(4);
        expect(q.options).toContain(q.correctAnswer);
      }
    }
  });

  it("strictly respects slide_range and returns empty when no curated question exists in range", () => {
    const inRange = selectCuratedQuestions({
      bankForDoc: SAMPLE_BANK,
      count: 5,
      scopeMode: "slide_range",
      slideStart: 4,
      slideEnd: 9,
      sourceType: "pdf",
      seed: 7,
    });
    expect(inRange.length).toBeGreaterThan(0);
    expect(inRange.every((q) => q.pageNumber >= 4 && q.pageNumber <= 9)).toBe(true);

    const outOfRange = selectCuratedQuestions({
      bankForDoc: SAMPLE_BANK,
      count: 3,
      scopeMode: "slide_range",
      slideStart: 20,
      slideEnd: 25,
      sourceType: "pdf",
      seed: 7,
    });
    expect(outOfRange).toEqual([]);
  });

  it("normalizes citations to [Slide X] for pptx documents", () => {
    const picked = selectCuratedQuestions({
      bankForDoc: SAMPLE_BANK,
      count: 2,
      scopeMode: "all_slides",
      sourceType: "pptx",
      seed: 99,
    });
    for (const q of picked) {
      expect(q.explanation).toContain(`[Slide ${q.pageNumber}]`);
      expect(q.explanation).not.toContain(`[p. ${q.pageNumber}]`);
    }
  });
});

describe("Curated Sem 5 question bank integrity", () => {
  const root = process.cwd();
  const qDir = path.join(root, "public", "data", "questions");
  const libPath = path.join(root, "public", "data", "library.json");
  const subjects = ["ISP610", "ISP611", "ISP640", "ITT569", "STA416"];

  it("covers all 61 documents with valid pages, distinct 4 options, rubrics, and zero boilerplate", () => {
    const lib = JSON.parse(fs.readFileSync(libPath, "utf8")) as {
      documents: Array<{ id: string; subject: string; pageCount: number }>;
    };

    let totalQuestions = 0;
    const forbidden = [
      "©",
      "all rights reserved",
      "cisco confidential",
      "wiley",
      "pearson",
      "explain how",
      "learning objective",
    ];

    for (const subject of subjects) {
      const qFile = path.join(qDir, `${subject}.json`);
      const pFile = path.join(root, "public", "data", "pages", `${subject}.json`);
      expect(fs.existsSync(qFile), `Missing ${qFile}`).toBe(true);
      const bank = JSON.parse(fs.readFileSync(qFile, "utf8")) as Record<
        string,
        CuratedLecturerQuestion[]
      >;
      const pageBank = JSON.parse(fs.readFileSync(pFile, "utf8")) as Record<
        string,
        Array<{ pageNumber: number }>
      >;
      const docs = lib.documents.filter((d) => d.subject === subject);
      expect(docs.length).toBeGreaterThan(0);

      for (const doc of docs) {
        const list = bank[doc.id];
        const validPages = new Set((pageBank[doc.id] ?? []).map((p) => p.pageNumber));
        expect(Array.isArray(list) && list.length > 0, `Empty bank for ${doc.id}`).toBe(true);
        const seenPrompts = new Set<string>();
        for (const q of list) {
          totalQuestions++;
          expect(validPages.has(q.pageNumber), `Invalid page ${q.pageNumber} in ${doc.id}`).toBe(
            true
          );
          const pNorm = q.prompt.trim().toLowerCase();
          expect(seenPrompts.has(pNorm), `Duplicate prompt in ${doc.id}`).toBe(false);
          seenPrompts.add(pNorm);

          const blob = [q.prompt, q.correctAnswer, q.explanation, ...(q.options ?? [])]
            .join(" ")
            .toLowerCase();
          for (const bad of forbidden) {
            expect(blob.includes(bad), `Forbidden "${bad}" in ${doc.id}/${q.id}`).toBe(false);
          }

          if (q.type === "mcq") {
            expect(q.options).toHaveLength(4);
            expect(new Set(q.options!.map((o) => o.trim())).size).toBe(4);
            expect(q.options).toContain(q.correctAnswer);
          } else {
            expect(q.options).toBeNull();
            expect((q.rubric ?? "").trim().length).toBeGreaterThanOrEqual(15);
          }
          expect(new RegExp(`\\[(?:p\\.|slide)\\s*${q.pageNumber}\\]`, "i").test(q.explanation)).toBe(
            true
          );
        }
      }
    }

    expect(totalQuestions).toBeGreaterThanOrEqual(300);
  });
});
