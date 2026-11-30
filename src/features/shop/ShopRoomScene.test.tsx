import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Product, ProductNode } from "./lib/queries";
import { PRODUCTS_PER_PAGE, ShopRoomScene } from "./ShopRoomScene";

function node(name: string, overrides: Partial<Product> = {}): ProductNode {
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
    render(<ShopRoomScene nodes={[]} page={0} totalPages={1} />);

    expect(screen.queryByText(/^Page \d+ of \d+$/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Previous products" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next products" })).not.toBeInTheDocument();
  });

  it("shows the page indicator and wires Prev/Next once there's more than one page", async () => {
    const onPrevPage = vi.fn();
    const onNextPage = vi.fn();
    const user = userEvent.setup();
    render(<ShopRoomScene nodes={[]} page={0} totalPages={2} onPrevPage={onPrevPage} onNextPage={onNextPage} />);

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
    render(<ShopRoomScene nodes={[]} page={1} totalPages={2} />);

    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous products" })).not.toBeDisabled();
    expect(screen.getByRole("button", { name: "Next products" })).toBeDisabled();
  });

  // D-82 had this room link "View all (wall)"/"View all (floor)" to the
  // plain-text /list/shop-wall and /list/shop-floor pages; removed per
  // D-84, the owner's own direct instruction — visitors shouldn't be sent
  // there from here. Regression guard: no such links exist any more.
  it("never renders a 'view all' link", () => {
    render(<ShopRoomScene nodes={[]} page={0} totalPages={1} />);

    expect(screen.queryByRole("button", { name: /View all/ })).not.toBeInTheDocument();
  });
});

// Client-review concept, second update (docs/decisions.md): every product
// now renders on the two walls; the floor is the empty plane. No floor
// rendering exists any more, so there's nothing left to test for it here.
describe("ShopRoomScene wall cards (client-review concept)", () => {
  it("renders a card per product, with its name/price/status, and wires onOpenProduct", () => {
    const onOpenProduct = vi.fn();
    render(
      <ShopRoomScene
        nodes={[node("Wall Belt A", { priceAmount: 55 }), node("Wall Belt B", { status: "sold" })]}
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

  it("PRODUCTS_PER_PAGE is the back wall + right wall capacity (one page fills both walls exactly)", () => {
    const nodes = Array.from({ length: PRODUCTS_PER_PAGE }, (_, i) => node(`Wall ${i}`));
    render(<ShopRoomScene nodes={nodes} page={0} totalPages={1} />);

    for (const n of nodes) expect(screen.getByText(n.product.name)).toBeInTheDocument();
  });
});
