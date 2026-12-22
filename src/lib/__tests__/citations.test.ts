import { describe, it, expect } from "vitest";
import {
  extractCitations,
  parseCitationSegments,
  formatCitation,
} from "../citations";

describe("Page & Slide Citation Parser", () => {
  it("extracts single, comma-separated, ranged, [Page X], and [Slide X] citations", () => {
    const text =
      "MSE equals MLE under Gaussian noise [p. 2]. Bias-variance appears in [p. 4, 5] and regularization extends across [p. 5-7]. Also see [Page 1], [Slide 3], and [Slides 6-8].";
    const result = extractCitations(text, 8);

    expect(result.validPages).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(result.invalidPages).toEqual([]);
    expect(result.rawMatches.length).toBe(6);
  });

  it("flags out-of-range page/slide numbers as invalid", () => {
    const text = "See [p. 2], [Slide 12], and [p. 0] for details.";
    const result = extractCitations(text, 8);

    expect(result.validPages).toEqual([2]);
    expect(result.invalidPages).toEqual([0, 12]);
  });

  it("splits text into ordered text and clickable citation segments preserving slide/page kind", () => {
    const segments = parseCitationSegments(
      "Regression fits a line [Slide 4] and R-squared checks fit [p. 5, 9].",
      8
    );

    expect(segments.map((s) => s.type)).toEqual([
      "text",
      "citation",
      "text",
      "citation",
      "text",
      "citation",
      "text",
    ]);

    const citations = segments.filter((s) => s.type === "citation");
    expect(citations).toEqual([
      { type: "citation", raw: "[Slide 4]", label: "Slide 4", pageNumber: 4, valid: true, kind: "slide" },
      { type: "citation", raw: "[p. 5]", label: "p. 5", pageNumber: 5, valid: true, kind: "page" },
      { type: "citation", raw: "[p. 9]", label: "p. 9", pageNumber: 9, valid: false, kind: "page" },
    ]);
  });

  it("formats citation badges according to source type", () => {
    expect(formatCitation(3)).toBe("[p. 3]");
    expect(formatCitation(3, "pdf")).toBe("[p. 3]");
    expect(formatCitation(3, "pptx")).toBe("[Slide 3]");
    expect(formatCitation(0, "pptx")).toBe("[Slide 1]");
  });
});
