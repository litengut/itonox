import { describe, expect, it } from "vitest";
import {
  blendHue,
  blendTint,
  rubberBand,
  settleTarget,
  swipeOffset,
  swipeProgress,
  swipeVelocity,
} from "./swipe";

describe("rubberBand", () => {
  it("is zero at rest and never exceeds the limit", () => {
    expect(rubberBand(0, 100)).toBe(0);
    expect(rubberBand(10_000, 100)).toBeLessThan(100);
    expect(rubberBand(-10_000, 100)).toBeGreaterThan(-100);
  });

  it("moves less per pixel the further it is pulled", () => {
    const first = rubberBand(50, 100);
    const second = rubberBand(100, 100) - first;
    expect(first).toBeGreaterThan(second);
  });

  it("keeps the sign of the pull", () => {
    expect(rubberBand(-40, 100)).toBeLessThan(0);
    expect(rubberBand(40, 100)).toBeGreaterThan(0);
  });
});

describe("swipeOffset", () => {
  it("follows the fingers 1:1 towards a neighbour", () => {
    expect(swipeOffset(120, 1, 3, 300)).toBe(120);
    expect(swipeOffset(-120, 1, 3, 300)).toBe(-120);
  });

  it("stops at one page of travel", () => {
    expect(swipeOffset(900, 1, 3, 300)).toBe(300);
    expect(swipeOffset(-900, 1, 3, 300)).toBe(-300);
  });

  it("rubber-bands past the first and last page", () => {
    const first = swipeOffset(200, 0, 3, 300);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(200);
    const last = swipeOffset(-200, 2, 3, 300);
    expect(last).toBeLessThan(0);
    expect(last).toBeGreaterThan(-200);
  });

  it("does nothing with a single space or no width", () => {
    expect(swipeOffset(100, 0, 1, 300)).toBe(0);
    expect(swipeOffset(100, 0, 3, 0)).toBe(0);
  });
});

describe("settleTarget", () => {
  it("snaps to the neighbour after dragging past a quarter of the width", () => {
    expect(settleTarget(-90, 0, 0, 3, 300)).toBe(1);
    expect(settleTarget(90, 0, 1, 3, 300)).toBe(-1);
  });

  it("springs back after a short slow drag", () => {
    expect(settleTarget(-40, 0, 0, 3, 300)).toBe(0);
    expect(settleTarget(0, 0, 1, 3, 300)).toBe(0);
  });

  it("commits a short fast flick", () => {
    expect(settleTarget(-50, -0.8, 0, 3, 300)).toBe(1);
    expect(settleTarget(50, 0.8, 2, 3, 300)).toBe(-1);
  });

  it("ignores a flick against the drag direction or without distance", () => {
    expect(settleTarget(-50, 0.8, 0, 3, 300)).toBe(0);
    expect(settleTarget(-10, -0.9, 0, 3, 300)).toBe(0);
  });

  it("never leaves the strip", () => {
    expect(settleTarget(200, 1, 0, 3, 300)).toBe(0);
    expect(settleTarget(-200, -1, 2, 3, 300)).toBe(0);
  });
});

describe("swipeProgress", () => {
  it("is the share of the page travelled, capped at 1", () => {
    expect(swipeProgress(-150, 300)).toBe(0.5);
    expect(swipeProgress(600, 300)).toBe(1);
    expect(swipeProgress(10, 0)).toBe(0);
  });
});

describe("tint blending", () => {
  it("takes the short way around the hue circle", () => {
    expect(blendHue(350, 10, 0.5)).toBeCloseTo(0);
    expect(blendHue(10, 350, 0.5)).toBeCloseTo(0);
    expect(blendHue(70, 150, 0.5)).toBeCloseTo(110);
  });

  it("blends chroma linearly and reaches both ends", () => {
    const from = { h: 70, c: 0.06 };
    const to = { h: 240, c: 0.02 };
    expect(blendTint(from, to, 0)).toEqual(from);
    expect(blendTint(from, to, 1).h).toBeCloseTo(240);
    expect(blendTint(from, to, 0.5).c).toBeCloseTo(0.04);
  });
});

describe("swipeVelocity", () => {
  it("is finger velocity: opposite to the wheel delta", () => {
    const samples = [
      { time: 0, dx: -20 },
      { time: 30, dx: -20 },
      { time: 60, dx: -20 },
    ];
    expect(swipeVelocity(samples, 60)).toBeCloseTo(1);
  });

  it("ignores old samples and single events", () => {
    expect(swipeVelocity([{ time: 0, dx: 50 }], 10)).toBe(0);
    expect(
      swipeVelocity(
        [
          { time: 0, dx: 50 },
          { time: 500, dx: 1 },
        ],
        500,
      ),
    ).toBe(0);
  });
});
