import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Product, ProductNode } from "./lib/queries";
import { ShopRoomScene } from "./ShopRoomScene";

function wallNode(name: string, overrides: Partial<Product> = {}): ProductNode {
  const product: Product = {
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
    sortOrder: 0,
    poster: null,
    ...overrides,
  };
  return { nodeId: name, x: 0, y: 0, width: 0, height: 0, rotation: 0, product };
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ShopRoomScene pagination (docs/decisions.md D-82)", () => {
  it("renders no pagination controls when there's only one page", () => {
    render(<ShopRoomScene floorNodes={[]} page={0} totalPages={1} />);

    expect(screen.queryByText(/^Page \d+ of \d+$/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Previous products" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next products" })).not.toBeInTheDocument();
  });

  it("shows the page indicator and wires Prev/Next once there's more than one page", async () => {
    const onPrevPage = vi.fn();
    const onNextPage = vi.fn();
    const user = userEvent.setup();
    render(
      <ShopRoomScene floorNodes={[]} page={0} totalPages={2} onPrevPage={onPrevPage} onNextPage={onNextPage} />
    );

    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
    const prev = screen.getByRole("button", { name: "Previous products" });
    const next = screen.getByRole("button", { name: "Next products" });
    expect(prev).toBeDisabled();
    expect(next).not.toBeDisabled();

    await user.click(next);
    expect(onNextPage).toHaveBeenCalledTimes(1);
    expect(onPrevPage).not.toHaveBeenCalled();
  });

  it("disables Next (not Prev) on the last page", () => {
    render(<ShopRoomScene floorNodes={[]} page={1} totalPages={2} />);

    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous products" })).not.toBeDisabled();
    expect(screen.getByRole("button", { name: "Next products" })).toBeDisabled();
  });

  // D-82 had this room link "View all (wall)"/"View all (floor)" to the
  // plain-text /list/shop-wall and /list/shop-floor pages; removed per
  // D-84, the owner's own direct instruction — visitors shouldn't be sent
  // there from here. Regression guard: no such links exist any more.
  it("never renders a 'view all' link", () => {
    render(<ShopRoomScene floorNodes={[]} page={0} totalPages={1} />);

    expect(screen.queryByRole("button", { name: /View all/ })).not.toBeInTheDocument();
  });
});

// Client-review concept (docs/decisions.md): wall-mounted cards, revived
// after D-78 moved everything to the floor. Floor rendering itself is
// untouched by any of this — no new tests for it here.
describe("ShopRoomScene wall cards (client-review concept)", () => {
  it("renders nothing on the walls when wallNodes is omitted", () => {
    render(<ShopRoomScene floorNodes={[]} page={0} totalPages={1} />);
    expect(screen.queryByText("Available")).not.toBeInTheDocument();
  });

  it("renders a card per wall product, with its name/price/status, and wires onOpenProduct", () => {
    const onOpenProduct = vi.fn();
    render(
      <ShopRoomScene
        floorNodes={[]}
        wallNodes={[wallNode("Wall Belt A", { priceAmount: 55 }), wallNode("Wall Belt B", { status: "sold" })]}
        page={0}
        totalPages={1}
        onOpenProduct={onOpenProduct}
      />
    );

    const cardA = screen.getByText("Wall Belt A").closest("button");
    expect(cardA).not.toBeNull();
    expect(cardA).toHaveTextContent("£55.00");
    expect(cardA).toHaveTextContent("Available");

    const cardB = screen.getByText("Wall Belt B").closest("button");
    expect(cardB).toHaveTextContent("Sold");

    fireEvent.click(cardA!);
    expect(onOpenProduct).toHaveBeenCalledWith("Wall Belt A");
  });

  it("caps at the back wall + right wall capacity rather than overflowing either surface", () => {
    const nodes = Array.from({ length: 13 }, (_, i) => wallNode(`Wall ${i}`));
    render(<ShopRoomScene floorNodes={[]} wallNodes={nodes} page={0} totalPages={1} />);

    // 4 (back wall) + 8 (right wall) = 12 — the 13th simply doesn't render
    // yet (see ShopRoomScene.tsx's own BACK_WALL_CAPACITY/
    // RIGHT_WALL_CAPACITY comment: a first-pass concept cap, not tuned).
    expect(screen.getByText("Wall 11")).toBeInTheDocument();
    expect(screen.queryByText("Wall 12")).not.toBeInTheDocument();
  });
});
