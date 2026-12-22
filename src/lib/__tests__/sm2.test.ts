import { describe, it, expect } from "vitest";
import {
  calculateSM2,
  INITIAL_EASE_FACTOR,
  MIN_EASE_FACTOR,
  previewIntervals,
  isCardDue,
  computeRetentionScore,
} from "../sm2";

describe("SM-2 Spaced Repetition Algorithm", () => {
  const fixedNow = new Date("2026-12-22T12:00:00.000Z");

  it("schedules initial successful reviews to 1 day, then 6 days, then interval * easeFactor", () => {
    const initial = {
      repetitions: 0,
      interval: 0,
      easeFactor: INITIAL_EASE_FACTOR,
    };

    const r1 = calculateSM2(initial, "good", fixedNow);
    expect(r1.repetitions).toBe(1);
    expect(r1.interval).toBe(1);
    expect(r1.quality).toBe(4);
    expect(r1.easeFactor).toBe(2.5);
    expect(r1.nextReviewDate.getTime()).toBe(fixedNow.getTime() + 1 * 86_400_000);

    const r2 = calculateSM2(r1, "good", fixedNow);
    expect(r2.repetitions).toBe(2);
    expect(r2.interval).toBe(6);
    expect(r2.nextReviewDate.getTime()).toBe(fixedNow.getTime() + 6 * 86_400_000);

    const r3 = calculateSM2(r2, "good", fixedNow);
    expect(r3.repetitions).toBe(3);
    expect(r3.interval).toBe(Math.round(6 * 2.5)); // 15 days
  });

  it("resets repetitions and interval to 1 day when rated Again (quality 1)", () => {
    const matureCard = {
      repetitions: 4,
      interval: 21,
      easeFactor: 2.5,
    };

    const res = calculateSM2(matureCard, "again", fixedNow);
    expect(res.quality).toBe(1);
    expect(res.repetitions).toBe(0);
    expect(res.interval).toBe(1);
    expect(res.easeFactor).toBeLessThan(2.5);
  });

  it("never allows easeFactor to drop below the 1.3 floor", () => {
    let state = {
      repetitions: 2,
      interval: 6,
      easeFactor: 1.35,
    };

    for (let i = 0; i < 10; i++) {
      state = calculateSM2(state, "again", fixedNow);
      expect(state.easeFactor).toBeGreaterThanOrEqual(MIN_EASE_FACTOR);
    }

    expect(state.easeFactor).toBe(MIN_EASE_FACTOR);
  });

  it("increases easeFactor on Easy (5) and decreases slightly on Hard (3)", () => {
    const base = { repetitions: 1, interval: 1, easeFactor: 2.5 };

    const easy = calculateSM2(base, "easy", fixedNow);
    const hard = calculateSM2(base, "hard", fixedNow);

    expect(easy.quality).toBe(5);
    expect(easy.easeFactor).toBe(2.6);
    expect(hard.quality).toBe(3);
    expect(hard.easeFactor).toBe(2.36);
  });

  it("previews intervals for all 4 ratings accurately", () => {
    const previews = previewIntervals(
      { repetitions: 2, interval: 10, easeFactor: 2.5 },
      fixedNow
    );
    expect(previews.again).toBe(1);
    expect(previews.hard).toBe(25);
    expect(previews.good).toBe(25);
    expect(previews.easy).toBe(25);
  });

  it("computes due status and retention score accurately", () => {
    expect(isCardDue("2026-12-21T00:00:00.000Z", fixedNow)).toBe(true);
    expect(isCardDue("2026-12-23T00:00:00.000Z", fixedNow)).toBe(false);

    expect(computeRetentionScore([])).toEqual({ retention: 0, hasReviews: false });
    expect(
      computeRetentionScore([
        { totalReviews: 4, correctReviews: 3 },
        { totalReviews: 6, correctReviews: 5 },
      ])
    ).toEqual({ retention: 80, hasReviews: true });
  });
});
