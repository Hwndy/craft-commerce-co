import { act } from "react";
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { Product, ProductNode } from "./lib/queries";

const { useProductNodes } = vi.hoisted(() => ({ useProductNodes: vi.fn() }));
vi.mock("./lib/useProducts", () => ({ useProductNodes }));

const sceneSpy = vi.hoisted(() => vi.fn());
vi.mock("./ShopRoomScene", async () => {
  const actual = await vi.importActual<typeof import("./ShopRoomScene")>("./ShopRoomScene");
  return {
    ...actual,
    ShopRoomScene: (props: unknown) => {
      sceneSpy(props);
      return null;
    },
  };
});

import { ShopRegion } from "./ShopRegion";
import { PRODUCTS_PER_PAGE } from "./ShopRoomScene";

function product(name: string, sortOrder: number): Product {
  return {
    id: name,
    slug: name,
    name,
    priceAmount: 40,
    priceCurrency: "GBP",
    description: null,
    bullets: [],
    status: "available",
    zone: "wall",
    onSale: false,
    sortOrder,
    poster: null,
  };
}

function nodes(count: number, prefix: string, sortOrderOffset = 0): ProductNode[] {
  return Array.from({ length: count }, (_, i) => ({
    nodeId: `${prefix}${i}`,
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    rotation: 0,
    product: product(`${prefix}${i}`, sortOrderOffset + i),
  }));
}

function mockRegions(wallNodes: ProductNode[], floorNodes: ProductNode[]) {
  useProductNodes.mockImplementation((region: string) =>
    region === "shop-wall" ? { data: wallNodes, isLoading: false } : { data: floorNodes, isLoading: false }
  );
}

function latestProps() {
  return sceneSpy.mock.calls.at(-1)![0];
}

// Client-review concept, update (docs/decisions.md): the wall and floor
// used to be pooled into one combined, paginated list (D-78/D-82) — the
// wall now goes to ShopRoomScene on its own, unpaginated; only the floor
// still paginates, and only over its own nodes, not the two zones mixed
// together.
describe("ShopRegion floor pagination (docs/decisions.md D-82)", () => {
  it("passes every floor product straight through on a single page when under PRODUCTS_PER_PAGE", () => {
    mockRegions(nodes(2, "wall-"), nodes(2, "floor-"));
    render(<ShopRegion title="Shop" centerX={0} centerY={0} />);

    const props = latestProps();
    expect(props.floorNodes).toHaveLength(2);
    expect(props.page).toBe(0);
    expect(props.totalPages).toBe(1);
  });

  it("orders the floor's own nodes by product.sortOrder", () => {
    // Deliberately seeded so the query's own order doesn't match sortOrder.
    const floor = [product("floor-a", 1), product("floor-b", 0)].map((p, i) => ({
      nodeId: `floor-${i}`,
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      rotation: 0,
      product: p,
    }));
    mockRegions([], floor);
    render(<ShopRegion title="Shop" centerX={0} centerY={0} />);

    expect(latestProps().floorNodes.map((n: ProductNode) => n.product.name)).toEqual(["floor-b", "floor-a"]);
  });

  it("paginates once the floor catalogue alone exceeds PRODUCTS_PER_PAGE, and Prev/Next page through it — unaffected by how many wall products there are", () => {
    mockRegions(nodes(20, "wall-"), nodes(PRODUCTS_PER_PAGE + 1, "floor-"));
    render(<ShopRegion title="Shop" centerX={0} centerY={0} />);

    let props = latestProps();
    expect(props.totalPages).toBe(2);
    expect(props.page).toBe(0);
    expect(props.floorNodes).toHaveLength(PRODUCTS_PER_PAGE);
    expect(props.floorNodes.map((n: ProductNode) => n.nodeId)).not.toContain(`floor-${PRODUCTS_PER_PAGE}`);
    // The wall is unpaginated — ShopRoomScene gets the whole thing every time.
    expect(props.wallNodes).toHaveLength(20);

    act(() => props.onNextPage());
    props = latestProps();
    expect(props.page).toBe(1);
    expect(props.floorNodes.map((n: ProductNode) => n.nodeId)).toEqual([`floor-${PRODUCTS_PER_PAGE}`]);

    act(() => props.onPrevPage());
    props = latestProps();
    expect(props.page).toBe(0);
  });

  // Same reasoning as D-78's original version of this test (found in
  // review, CodeRabbit, PR #30): the two queries settle independently, so
  // computing either list before both have resolved could render a page
  // that's about to change under a visitor's hands the instant the slower
  // query catches up.
  it("renders nothing until both the wall and floor queries have settled", () => {
    useProductNodes.mockImplementation((region: string) =>
      region === "shop-wall" ? { data: undefined, isLoading: true } : { data: nodes(3, "floor-"), isLoading: false }
    );
    render(<ShopRegion title="Shop" centerX={0} centerY={0} />);

    const props = latestProps();
    expect(props.floorNodes).toEqual([]);
    expect(props.wallNodes).toEqual([]);
    expect(props.totalPages).toBe(1);
  });
});
