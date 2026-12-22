import { describe, it, expect } from "vitest";
import {
  buildCompleteSlideNotes,
  buildDeckGroundedDistractors,
  buildStudyTricks,
  computeSlideCoverage,
  ensureCompleteSlideCoverage,
  selectSlidesForExam,
} from "../slideStudyEngine";

describe("Slide-Grounded Study Engine", () => {
  it("covers 100% of slides on a 25-slide deck with ZERO truncation and separate Extra Explanation", () => {
    const slides = Array.from({ length: 25 }, (_, i) => ({
      pageNumber: i + 1,
      content: `Slide Topic ${i + 1}\n- Key point A for slide ${i + 1}\n- Key point B for slide ${i + 1}\n- Key point C for slide ${i + 1}\n- Key point D for slide ${i + 1}\n- Key point E for slide ${i + 1}\n- Formula: y_${i + 1} = a + b * x`,
      wordCount: 40,
    }));

    const result = buildCompleteSlideNotes("25-Slide Lecture", slides, "pptx");
    expect(result.notes.length).toBe(25);
    expect(result.cues.length).toBe(25);

    const cov = computeSlideCoverage(result.notes, 25);
    expect(cov.isComplete).toBe(true);
    expect(cov.coveredPages.length).toBe(25);
    expect(cov.missingPages).toEqual([]);

    // Ensure NO 4-sentence cap dropped bullets E or Formula
    const slide12 = result.notes.find((n) => n.pageNumber === 12)!;
    expect(slide12.bullets.some((b) => b.includes("Key point E for slide 12"))).toBe(true);
    expect(slide12.bullets.some((b) => b.includes("y_12 = a + b * x"))).toBe(true);
    expect(slide12.bullets.every((b) => b.includes("[Slide 12]"))).toBe(true);
    expect(slide12.extraExplanation).toBeTruthy();
    expect(slide12.extraExplanation).toContain("Formula focus");
  });

  it("backfills missing slides in ensureCompleteSlideCoverage", () => {
    const slides = [
      { pageNumber: 1, content: "Intro\nWelcome to cell biology.", wordCount: 5 },
      { pageNumber: 2, content: "Mitosis\nCells divide into two identical daughter cells.", wordCount: 8 },
      { pageNumber: 3, content: "Meiosis\nProduces four haploid gametes.", wordCount: 5 },
    ];
    const partial = {
      cues: [{ question: "What is intro?", tag: "Overview", pageNumber: 1 }],
      notes: [{ heading: "Intro", pageNumber: 1, bullets: ["Welcome to cell biology. [Slide 1]"] }],
      summary: "Partial summary.",
    };
    const repaired = ensureCompleteSlideCoverage(partial, slides, "pptx");
    const cov = computeSlideCoverage(repaired.notes, 3);
    expect(cov.isComplete).toBe(true);
    expect(cov.missingPages).toEqual([]);
  });

  it("builds grounded acronyms, exam traps, and memory hooks strictly from slide terms", () => {
    const slides = [
      {
        pageNumber: 1,
        content: `Cell Division Framework
- Prophase: Chromosomes condense and spindle forms.
- Metaphase: Chromosomes align along the equator.
- Anaphase: Sister chromatids separate to opposite poles.
- Telophase: Nuclear envelopes reform around nuclei.`,
        wordCount: 30,
      },
      {
        pageNumber: 2,
        content: `Mitosis vs Meiosis
Mitosis produces diploid identical cells unlike meiosis which creates haploid gametes.
Meiosis involves two sequential rounds of division.`,
        wordCount: 22,
      },
      {
        pageNumber: 3,
        content: `DNA Replication
DNA Polymerase: Enzyme that synthesizes the new DNA strand using template base pairing.`,
        wordCount: 15,
      },
    ];

    const tricks = buildStudyTricks("Biology 101", slides, "pptx");
    expect(tricks.acronyms.length).toBeGreaterThan(0);

    const pmat = tricks.acronyms.find((a) => a.acronym === "PMAT");
    expect(pmat).toBeDefined();
    expect(pmat!.entries.map((e) => e.term)).toEqual([
      "Prophase",
      "Metaphase",
      "Anaphase",
      "Telophase",
    ]);
    expect(pmat!.entries.every((e) => e.pageNumber === 1)).toBe(true);

    expect(tricks.studyPlan.recommendedOrder.length).toBeGreaterThan(0);
    expect(tricks.studyPlan.examTraps.some((t) => /mitosis/i.test(t.label) || /mitosis/i.test(t.detail))).toBe(true);
    expect(tricks.memoryHooks.length).toBeGreaterThan(0);
    expect(tricks.memoryHooks[0].slideDefinition).toBeTruthy();
    expect(tricks.memoryHooks[0].memoryAid).toBeTruthy();
  });

  it("never emits hardcoded ML distractors on non-ML decks", () => {
    const bioSlides = [
      { pageNumber: 1, content: "Chloroplasts carry out photosynthesis inside plant cells.", wordCount: 7 },
      { pageNumber: 2, content: "Mitochondria generate ATP through cellular respiration pathways.", wordCount: 7 },
    ];
    const distractors = buildDeckGroundedDistractors(
      "Chloroplasts carry out photosynthesis inside plant cells.",
      bioSlides,
      1,
      "Photosynthesis"
    );
    expect(distractors.length).toBe(3);
    const joined = distractors.join(" ").toLowerCase();
    expect(joined).not.toContain("unseen test data");
    expect(joined).not.toContain("random initialization");
    expect(joined).not.toContain("input features");
    expect(joined).toContain("mitochondria");
  });

  it("selects slides evenly for all_slides and strictly bounds slide_range", () => {
    const pages = Array.from({ length: 10 }, (_, i) => ({
      pageNumber: i + 1,
      content: `Content for slide ${i + 1}`,
      wordCount: 4,
    }));

    const even5 = selectSlidesForExam(pages, 5, "all_slides");
    expect(even5.length).toBe(5);
    expect(new Set(even5.map((p) => p.pageNumber)).size).toBe(5);

    const range = selectSlidesForExam(pages, 5, "slide_range", 3, 6);
    expect(range.length).toBe(5);
    expect(range.every((p) => p.pageNumber >= 3 && p.pageNumber <= 6)).toBe(true);
  });
});
