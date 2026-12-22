import { describe, it, expect } from "vitest";
import {
  computeTopicWeights,
  allocateQuestionsByTopic,
  stepDifficulty,
  calculateTopicMastery,
} from "../adaptive";

describe("Adaptive Quiz & Mastery Logic", () => {
  const topics = [
    { id: "weak", name: "Bias-Variance", masteryScore: 25 },
    { id: "mid", name: "Logistic Regression", masteryScore: 60 },
    { id: "strong", name: "Linear Regression", masteryScore: 95 },
  ];

  it("assigns strictly higher weights to weaker topics", () => {
    const weights = computeTopicWeights(topics);
    const byId = Object.fromEntries(weights.map((w) => [w.topicId, w.weight]));
    expect(byId.weak).toBeGreaterThan(byId.mid);
    expect(byId.mid).toBeGreaterThan(byId.strong);
  });

  it("allocates questions summing exactly to questionCount and favoring weak topics", () => {
    const alloc = allocateQuestionsByTopic(topics, 10);
    const total = alloc.reduce((sum, a) => sum + a.count, 0);
    expect(total).toBe(10);

    const byId = Object.fromEntries(alloc.map((a) => [a.topicId, a.count]));
    expect(byId.weak).toBeGreaterThan(byId.strong ?? 0);
  });

  it("supports strict focus mode for Drill Weakest Topic", () => {
    const alloc = allocateQuestionsByTopic(topics, 5, "weak", true);
    expect(alloc).toEqual([{ topicId: "weak", count: 5 }]);
  });

  it("steps difficulty up on two consecutive correct answers and clamps at hard", () => {
    expect(stepDifficulty("easy", [true, true])).toBe("medium");
    expect(stepDifficulty("medium", [true, true])).toBe("hard");
    expect(stepDifficulty("hard", [true, true])).toBe("hard");
  });

  it("steps difficulty down on struggling streaks and clamps at easy", () => {
    expect(stepDifficulty("hard", [false, false])).toBe("medium");
    expect(stepDifficulty("medium", [false, false])).toBe("easy");
    expect(stepDifficulty("easy", [false, false])).toBe("easy");
    // Last 3 has only 1 correct -> step down
    expect(stepDifficulty("hard", [true, false, false])).toBe("medium");
    expect(stepDifficulty("medium", [false, true, false])).toBe("easy");
  });

  it("holds difficulty steady on mixed short streaks", () => {
    expect(stepDifficulty("medium", [true])).toBe("medium");
    expect(stepDifficulty("medium", [true, false])).toBe("medium");
    expect(stepDifficulty("medium", [true, false, true])).toBe("medium");
  });

  it("combines quiz accuracy (65%) and flashcard retention (35%)", () => {
    expect(
      calculateTopicMastery({
        quizCorrect: 8,
        quizTotal: 10,
        flashcardRetention: 60,
        hasFlashcardReviews: true,
      })
    ).toBe(73); // 80*0.65 + 60*0.35 = 52 + 21

    expect(
      calculateTopicMastery({
        quizCorrect: 3,
        quizTotal: 4,
        flashcardRetention: 0,
        hasFlashcardReviews: false,
      })
    ).toBe(75);

    expect(
      calculateTopicMastery({
        quizCorrect: 0,
        quizTotal: 0,
        flashcardRetention: 84,
        hasFlashcardReviews: true,
      })
    ).toBe(84);

    expect(
      calculateTopicMastery({
        quizCorrect: 0,
        quizTotal: 0,
        flashcardRetention: 0,
        hasFlashcardReviews: false,
      })
    ).toBe(0);
  });
});
