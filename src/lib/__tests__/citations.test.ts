import { describe, it, expect } from "vitest";
import {
  extractCitations,
  parseCitationSegments,
  formatCitation,
} from "../citations";

describe("Page Citation Parser", () => {
  it("extracts single, comma-separated, ranged, and [Page X] citations", () => {
    const text =
      "MSE equals MLE under Gaussian noise [p. 2]. Bias-variance appears in [p. 4, 5] and regularization extends across [p. 5-7]. Also see [Page 1].";
    const result = extractCitations(text, 8);

    expect(result.validPages).toEqual([1, 2, 4, 5, 6, 7]);
    expect(result.invalidPages).toEqual([]);
    expect(result.rawMatches.length).toBe(4);
  });

  it("flags out-of-range page numbers as invalid", () => {
    const text = "See [p. 2] and [p. 12] and [p. 0] for details.";
    const result = extractCitations(text, 8);

    expect(result.validPages).toEqual([2]);
    expect(result.invalidPages).toEqual([0, 12]);
  });

  it("splits text into ordered text and clickable citation segments", () => {
    const segments = parseCitationSegments(
      "Overfitting occurs with high variance [p. 4] and L1 fixes it [p. 5, 9].",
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
      { type: "citation", raw: "[p. 4]", label: "p. 4", pageNumber: 4, valid: true },
      { type: "citation", raw: "[p. 5]", label: "p. 5", pageNumber: 5, valid: true },
      { type: "citation", raw: "[p. 9]", label: "p. 9", pageNumber: 9, valid: false },
    ]);
  });

  it("formats citation badges consistently", () => {
    expect(formatCitation(3)).toBe("[p. 3]");
    expect(formatCitation(0)).toBe("[p. 1]");
  });
});
