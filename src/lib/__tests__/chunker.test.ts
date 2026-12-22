import { describe, it, expect } from "vitest";
import {
  splitRawTextIntoPages,
  chunkDocumentPages,
  rankPagesByQuery,
} from "../chunker";

describe("Page-Preserving Chunker & BM25 Retriever", () => {
  it("splits Markdown headings into sequential virtual pages starting at 1", () => {
    const raw = `# Lecture 1: Linear Models
Linear regression fits a hyperplane minimizing mean squared error.

## Gradient Descent
Feature scaling prevents elongated elliptical contours from slowing convergence.

## Regularization
Lasso L1 drives irrelevant coefficients to exact zero.`;

    const pages = splitRawTextIntoPages(raw);
    expect(pages.length).toBe(3);
    expect(pages.map((p) => p.pageNumber)).toEqual([1, 2, 3]);
    expect(pages[0].content).toContain("Linear regression");
    expect(pages[1].content).toContain("Feature scaling");
    expect(pages[2].content).toContain("Lasso L1");
  });

  it("splits explicit --- page --- separators into exact numbered pages", () => {
    const raw = `First topic about entropy.\n--- page 2 ---\nSecond topic about sigmoid.\n---\nThird topic about PCA.`;
    const pages = splitRawTextIntoPages(raw);
    expect(pages.map((p) => p.pageNumber)).toEqual([1, 2, 3]);
    expect(pages[1].content).toContain("sigmoid");
  });

  it("chunks long pages while strictly preserving each page's exact pageNumber", () => {
    const p1Text = "Alpha concept explains regression. ".repeat(40);
    const p2Text = "Beta concept explains decision trees. ".repeat(40);
    const chunks = chunkDocumentPages(
      [
        { pageNumber: 1, content: p1Text },
        { pageNumber: 2, content: p2Text },
      ],
      { maxChunkChars: 400, overlapChars: 50 }
    );

    const p1Chunks = chunks.filter((c) => c.pageNumber === 1);
    const p2Chunks = chunks.filter((c) => c.pageNumber === 2);

    expect(p1Chunks.length).toBeGreaterThan(1);
    expect(p2Chunks.length).toBeGreaterThan(1);
    // Ensure zero cross-page text leakage
    expect(p1Chunks.every((c) => !c.content.includes("Beta concept"))).toBe(true);
    expect(p2Chunks.every((c) => !c.content.includes("Alpha concept"))).toBe(true);
  });

  it("ranks the most relevant pages highest via BM25 and omits unrelated queries", () => {
    const pages = [
      { pageNumber: 1, content: "Linear regression uses MSE cost and normal equations." },
      { pageNumber: 2, content: "Bias variance tradeoff explains overfitting and underfitting." },
      { pageNumber: 3, content: "Logistic regression uses sigmoid and binary cross entropy." },
    ];

    const hits = rankPagesByQuery(pages, "how does overfitting relate to variance?", 2);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].pageNumber).toBe(2);

    const misses = rankPagesByQuery(pages, "sourdough bread yeast fermentation oven", 2);
    expect(misses).toEqual([]);
  });
});
