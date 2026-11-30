import { useState } from "react";

import { Region } from "@/canvas/Region";

import { PRODUCTS_PER_PAGE, ShopRoomScene } from "./ShopRoomScene";
import type { ProductNode } from "./lib/queries";
import { useProductNodes } from "./lib/useProducts";

export interface ShopRegionProps {
  title: string;
  centerX: number;
  centerY: number;
  onOpenProduct?: (slug: string) => void;
}

// A fixed footprint for the whole room corner (docs/decisions.md D-71,
// client feedback Step 7, third correction) — the scene lays its own
// belts out with a CSS grid/absolute positions inside each surface now,
// not from each canvas_node's own stored x/y/width/height/rotation, so
// the region's rect no longer needs computing from a node bounding box.
const SCENE_WIDTH = 1600;
const SCENE_HEIGHT = 900;

function byDisplayOrder(a: ProductNode, b: ProductNode): number {
  return a.product.sortOrder - b.product.sortOrder || (a.nodeId < b.nodeId ? -1 : a.nodeId > b.nodeId ? 1 : 0);
}

/**
 * The one Shop room — the owner's own design shows the two walls and the
 * floor together as one continuous scene, not as two separately-navigable
 * flat panels, so there's only ever one of these to mount (docs/
 * decisions.md D-71's "sixth correction" — Gallery.tsx used to mount
 * this twice, once as "shop-wall" and once as "shop-floor", each at a
 * different world position 1200 units apart, which put two full copies
 * of the identical room in the DOM at once: every product's own
 * accessible name existed twice, which is what a real CI run's Playwright
 * strict-mode violation on `getByRole("button", { name: /Sample Belt
 * No\.2/ })` caught. "shop-wall" and "shop-floor" still both exist as
 * named viewpoints — Gallery.tsx just points both cameras at this one
 * physical region now, rather than mounting a duplicate for the second
 * one to fly to.
 *
 * **Client-review concept, second update (docs/decisions.md):** D-78
 * pooled both admin zones into one combined, paginated list rendered on
 * the floor; a first concept update split that back into separate
 * `wallNodes`/`floorNodes`, paginating the floor alone while the wall
 * stayed unpaginated; this update pools the two zones back into one list
 * again, same as D-78 did — the difference is only where `ShopRoomScene`
 * renders that pooled list now (the two walls, not the floor). The two
 * admin-side queries below (by `canvas_nodes.region`) are unaffected
 * either way — that's still how an admin categorises a product, and
 * which physical surface the room draws it on has never depended on
 * that category once D-78 first pooled the two.
 */
export function ShopRegion({ title, centerX, centerY, onOpenProduct }: ShopRegionProps) {
  const { data: wallNodes, isLoading: isWallLoading } = useProductNodes("shop-wall");
  const { data: floorNodes, isLoading: isFloorLoading } = useProductNodes("shop-floor");
  const [page, setPage] = useState(0);

  // Same reasoning as the old capacity split (found in review, CodeRabbit,
  // PR #30): the two queries settle independently, so computing the
  // combined, paginated list before both have resolved could render a
  // page that's about to change under a visitor's hands the instant the
  // slower query catches up. Nothing renders until both are settled —
  // the same "nothing published here yet" state this room already shows
  // before any data arrives.
  const bothSettled = !isWallLoading && !isFloorLoading;
  const allNodes = bothSettled ? [...(wallNodes ?? []), ...(floorNodes ?? [])].sort(byDisplayOrder) : [];

  const totalPages = Math.max(1, Math.ceil(allNodes.length / PRODUCTS_PER_PAGE));
  const currentPage = Math.min(page, totalPages - 1);
  const shownNodes = allNodes.slice(currentPage * PRODUCTS_PER_PAGE, (currentPage + 1) * PRODUCTS_PER_PAGE);

  return (
    <Region
      id="shop-wall"
      title={title}
      x={centerX - SCENE_WIDTH / 2}
      y={centerY - SCENE_HEIGHT / 2}
      width={SCENE_WIDTH}
      height={SCENE_HEIGHT}
    >
      <ShopRoomScene
        nodes={shownNodes}
        onOpenProduct={onOpenProduct}
        page={currentPage}
        totalPages={totalPages}
        // Based on currentPage (the clamped, actually-displayed page), not
        // the raw stored page state — found in review (CodeRabbit, PR #36):
        // if the catalogue shrinks while a visitor is on a later page (e.g.
        // stored page=2 while totalPages drops to 2, clamped to display
        // "Page 2 of 2"), computing the next page from the stale stored
        // value needed two Prev clicks to move the display back by one.
        onPrevPage={() => setPage(Math.max(0, currentPage - 1))}
        onNextPage={() => setPage(Math.min(totalPages - 1, currentPage + 1))}
      />
    </Region>
  );
}
