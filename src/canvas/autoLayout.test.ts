import { describe, expect, it } from "vitest";

import { phyllotaxisAutoLayout } from "./autoLayout";

function node(id: string, width = 100, height = 100) {
  return { id, width, height };
}

describe("phyllotaxisAutoLayout", () => {
  it("is deterministic: same ids, same order, same output", () => {
    const first = phyllotaxisAutoLayout([node("a"), node("b"), node("c")]);
    const second = phyllotaxisAutoLayout([node("a"), node("b"), node("c")]);
    expect(second).toEqual(first);
  });

  it("places nodes at strictly increasing distance from the centre", () => {
    const positions = phyllotaxisAutoLayout(
      Array.from({ length: 10 }, (_, i) => node(`n${i}`)),
      { centerX: 0, centerY: 0 }
    );
    const distance = (p: { x: number; y: number }, w: number, h: number) =>
      Math.hypot(p.x + w / 2, p.y + h / 2);
    for (let i = 1; i < positions.length; i++) {
      expect(distance(positions[i], 100, 100)).toBeGreaterThan(distance(positions[i - 1], 100, 100));
    }
  });

  it("always returns rotation 0 — a clean reset, not collage's own tilt jitter", () => {
    const positions = phyllotaxisAutoLayout([node("a"), node("b")]);
    expect(positions.every((p) => p.rotation === 0)).toBe(true);
  });

  it("positions by each node's own centre, not its top-left corner — preserves the caller's width/height exactly", () => {
    const [wide] = phyllotaxisAutoLayout([node("a", 400, 50)], { centerX: 1000, centerY: 1000 });
    // index 0 sits exactly at the centre (radius 200*sqrt(1), angle 0 -> +x axis).
    expect(wide.x + 400 / 2).toBeCloseTo(1200, 5);
    expect(wide.y + 50 / 2).toBeCloseTo(1000, 5);
  });

  it("respects a custom centre and radiusStep", () => {
    const [first] = phyllotaxisAutoLayout([node("a", 0, 0)], { centerX: 500, centerY: -300, radiusStep: 10 });
    expect(first.x).toBeCloseTo(510, 5);
    expect(first.y).toBeCloseTo(-300, 5);
  });

  it("returns an empty array for no nodes", () => {
    expect(phyllotaxisAutoLayout([])).toEqual([]);
  });
});
