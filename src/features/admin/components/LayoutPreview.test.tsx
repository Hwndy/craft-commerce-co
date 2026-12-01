import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { AdminLayoutNode } from "../lib/adminLayout";

import { LayoutPreview } from "./LayoutPreview";

function node(overrides: Partial<AdminLayoutNode> = {}): AdminLayoutNode {
  return {
    id: "00000000-0000-0000-0000-000000000500",
    region: "about",
    nodeType: "region-label",
    x: 0,
    y: 0,
    width: 100,
    height: 50,
    rotation: 0,
    layer: 0,
    published: false,
    ...overrides,
  };
}

describe("LayoutPreview", () => {
  it("shows an empty state for a region with no nodes", () => {
    render(<LayoutPreview nodes={[]} />);
    expect(screen.getByText("No nodes in this region yet.")).toBeInTheDocument();
  });

  it("renders one polygon per node", () => {
    const { container } = render(
      <LayoutPreview nodes={[node(), node({ id: "00000000-0000-0000-0000-000000000501", x: 200, y: 200 })]} />
    );
    expect(container.querySelectorAll("polygon")).toHaveLength(2);
  });

  it("highlights the selected node only", () => {
    const { container } = render(
      <LayoutPreview
        nodes={[node(), node({ id: "00000000-0000-0000-0000-000000000501", x: 200, y: 200 })]}
        selectedId="00000000-0000-0000-0000-000000000501"
      />
    );
    const polygons = container.querySelectorAll("polygon");
    expect(polygons[0]).toHaveClass("fill-foreground/10");
    expect(polygons[1]).toHaveClass("fill-primary/30");
  });

  it("covers a rotated node's actual rotated extent, not just its unrotated box", () => {
    const { container } = render(<LayoutPreview nodes={[node({ width: 100, height: 20, rotation: 45 })]} />);
    const svg = container.querySelector("svg");
    const viewBox = svg?.getAttribute("viewBox") ?? "";
    const [, , , vbHeight] = viewBox.split(" ").map(Number);
    // A 100x20 rect's unrotated height is 20, so an implementation that
    // ignored rotation would give a viewBox height of 20 + 2*40 = 100.
    // Rotating 45° makes its axis-aligned extent on both axes
    // (100+20)/√2 ≈ 85, so the real viewBox height is ≈ 85 + 2*40 = 165 —
    // well past the naive 100, which is what this checks for without
    // pinning an exact number.
    expect(vbHeight).toBeGreaterThan(140);
  });
});
