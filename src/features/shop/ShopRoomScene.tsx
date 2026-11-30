import { useIsMobile } from "@/hooks/use-mobile";

import { WallProductCard, wallPosterUrl } from "./WallProductCard";
import type { ProductNode } from "./lib/queries";

// The room's own geometry — a real 3D corner (two upright walls meeting at
// 90°, one flat floor), built exactly to the owner's own spec rather than
// a flat clip-path illusion (docs/decisions.md D-71, client feedback
// Step 7, third correction). WALL_H/DEPTH/WIDTH name the surfaces' real
// sizes so the anchor's own math below stays legible instead of a wall of
// magic numbers.
const WALL_H = 470;
const DEPTH = 760;
const WIDTH = 980;

// Client-review concept, second update (docs/decisions.md): the client
// confirmed the wall-card look (first added alongside the floor) and
// asked to go further — move every product onto the wall and leave the
// floor empty, reversing D-78 a second time rather than running both
// surfaces at once.
//
// Third update (docs/decisions.md): the client flagged two more things
// on this same concept — the back wall's single row sat visibly lower
// on screen than the right wall's, and the right wall (then capped at
// one row of 3) should hold 6 in two rows like the back wall's own
// density. Both measured directly (e2e/shop-geometry.spec.ts) rather
// than assumed:
//  - BACK_WALL_Y was tuned down from 220 to 110 so the back wall's own
//    card nearest the corner (index 3) lands at very nearly the same
//    on-screen top edge as the right wall's own card nearest the corner
//    (index 0) — the seam where a viewer's eye actually tracks "is this
//    level", not a flat match across the whole row (the two walls are
//    different planes under one `perspective` scene, so matching every
//    card everywhere isn't possible — each row still drifts down, away
//    from the corner, on both walls, which reads as the same consistent
//    perspective rather than a mismatch).
//  - A second right-wall row was tried once before (an earlier round)
//    and measured clean on desktop chromium but overlapping on
//    mobile-chrome — this round re-measured with a wider row gap
//    (RIGHT_WALL_Y's second value) until both desktop chromium and
//    mobile-chrome cleared it; the project's own extra scale(0.55)
//    transform on mobile (ShopRoomScene's anchorTransform) changes the
//    perspective math enough that a gap clean on desktop isn't
//    automatically clean on mobile too.
const WALL_CARD_W = 170;
const WALL_CARD_H = 200;
const BACK_WALL_CAPACITY = 4;
const BACK_WALL_Y = 110;
const BACK_WALL_X = [40, 270, 500, 730];
const RIGHT_WALL_CAPACITY = 6;
const RIGHT_WALL_X = [20, 280, 540];
// Fourth update (docs/decisions.md): [120, 450] → [40, 370]. The real
// `<CanvasChrome>` top/bottom bars (position: fixed overlays — ~44px top,
// ~72px bottom, measured from that component's own classes) sit over this
// whole scene in production, not accounted for by the camera's raw
// viewport math; e2e/shop-geometry.spec.ts's own test fixture never
// rendered them, so the second row sat inside the raw viewport but partly
// *under* the real bottom bar on common desktop window heights (the
// client's own report: a card "hiding underneath" with no way to scroll
// to it). Fixed by raising the right wall specifically, not the whole
// room: an earlier attempt shifted the shared anchor (below) instead,
// which also moved the back wall — fine on this sandbox's own Chromium,
// but it ate into the back wall's own top-bar clearance just enough to
// fail for real on `mobile-safari` (actual WebKit, only ever caught in
// CI — no WebKit binary exists in this sandbox at all), on a card this
// change had no reason to touch in the first place. Moving only
// `RIGHT_WALL_Y` leaves the back wall at the exact position D-89 already
// shipped (real CI already passed every project at that position before
// this bug existed), and still clears the bottom bar with margin to
// spare on both `chromium` and `mobile-chrome`.
const RIGHT_WALL_Y = [40, 370];

// A *page* size now, not a hard cap (docs/decisions.md D-82's own
// reasoning, carried over from the floor grid to the wall): ShopRegion.tsx
// paginates the full, ordered catalogue through this many at a time.
// Measured directly against this file's own real rendered geometry
// (e2e/shop-geometry.spec.ts), same discipline the floor grid got before
// it — the room is a true CSS `perspective` scene, so flat 2D pixel math
// doesn't reliably predict final on-screen bounding boxes.
export const PRODUCTS_PER_PAGE = BACK_WALL_CAPACITY + RIGHT_WALL_CAPACITY;

interface WallCardsProps {
  nodes: ProductNode[];
  xs: number[];
  ys: number[];
  onOpenProduct?: (slug: string) => void;
}

function WallCards({ nodes, xs, ys, onOpenProduct }: WallCardsProps) {
  const perRow = xs.length;
  return (
    <>
      {nodes.map((node, index) => (
        <WallProductCard
          key={node.nodeId}
          name={node.product.name}
          price={node.product.priceAmount}
          currency={node.product.priceCurrency}
          status={node.product.status}
          posterUrl={wallPosterUrl(node.product)}
          onClick={onOpenProduct ? () => onOpenProduct(node.product.slug) : undefined}
          style={{
            left: xs[index % perRow],
            top: ys[Math.floor(index / perRow)],
            width: WALL_CARD_W,
            height: WALL_CARD_H,
          }}
        />
      ))}
    </>
  );
}

export interface ShopRoomSceneProps {
  /** This page's products — all on the wall now (see this file's own
   * header comment). */
  nodes: ProductNode[];
  onOpenProduct?: (slug: string) => void;
  /** 0-indexed current page and the total page count, for the Prev/Next
   * controls (docs/decisions.md D-82) — hidden entirely when there's only
   * one page, same spirit as the old overflow buttons only appearing once
   * there was somewhere else to go. */
  page: number;
  totalPages: number;
  onPrevPage?: () => void;
  onNextPage?: () => void;
}

/**
 * The Product Display's own 3D room corner (docs/decisions.md D-71,
 * client feedback Step 7, third correction) — built to the owner's own
 * exact spec after two earlier attempts (a flat clip-path illusion, then
 * a two-pane rotateY illusion) still didn't read as a real corner. A
 * single `perspective` scene holds one zero-size anchor; every surface
 * hangs off that anchor with its own `transform`, not a separate
 * perspective context each, so all three stay in one consistent 3D space.
 * The two wall faces are real, perpendicular planes (rotateY(-90deg) on
 * the right wall) meeting the back wall at a true corner, and the floor
 * is a third plane hinged flat off the back wall's bottom edge
 * (rotateX(90deg)) — not two differently-coloured walls stacked over a
 * trapezoid, which is the one thing corrected twice already.
 *
 * Products render on the two wall planes now, not the floor (client-
 * review concept, docs/decisions.md): D-78 (18 Nov 2026) had moved every
 * product onto the floor and left both walls as plain signage; a first
 * concept update put a `WallProductCard` grid back on the walls alongside
 * the floor's own unchanged grid; this second update removes the floor's
 * own products entirely, so the floor is now the empty, undecorated plane
 * the walls used to be under D-78 — the two surfaces have fully swapped
 * roles twice over.
 */
export function ShopRoomScene({ nodes, onOpenProduct, page, totalPages, onPrevPage, onNextPage }: ShopRoomSceneProps) {
  const isMobile = useIsMobile();
  const anchorTransform = `translateZ(-760px) rotateX(-16deg) rotateY(38deg)${isMobile ? " scale(0.55)" : ""}`;
  const backWallNodes = nodes.slice(0, BACK_WALL_CAPACITY);
  const rightWallNodes = nodes.slice(BACK_WALL_CAPACITY, BACK_WALL_CAPACITY + RIGHT_WALL_CAPACITY);

  return (
    // White, not bg-shop-cream (docs/decisions.md): this fallback is only a
    // safety net for the 3D transform's own edges at odd viewport sizes —
    // Region.tsx has no background of its own, so every other region's
    // content sits directly on the Board's real white (Board.tsx). cream
    // was a visible, different-toned rectangle behind the room, reading as
    // a separate card pasted onto the canvas rather than content on it.
    <div
      className="relative h-[852px] w-full overflow-hidden bg-white"
      style={{ perspective: "1600px", perspectiveOrigin: "50% 30%" }}
    >
      <div
        className="absolute h-0 w-0"
        style={{
          left: "calc(50% + 230px)",
          top: 120,
          transformStyle: "preserve-3d",
          transform: anchorTransform,
        }}
      >
        {/* Back/left wall — sits in the anchor's own plane (z = 0), facing
            the viewer directly; no transform of its own beyond that. */}
        <div
          className="absolute bg-shop-wall-back shadow-[inset_40px_0_60px_-10px_rgba(120,40,60,0.12)]"
          style={{ left: -WIDTH, top: 0, width: WIDTH, height: WALL_H }}
        >
          <div className="absolute left-8 top-8 flex flex-col gap-1">
            <span className="whitespace-nowrap font-heading text-3xl font-semibold text-shop-ink">
              ALL LIFE <em className="font-normal italic">shop</em>
            </span>
            <span className="whitespace-nowrap font-body text-sm italic text-shop-ink/70">
              belts from repurposed bike tyre · sand-cast aluminium buckles
            </span>
          </div>
          <WallCards nodes={backWallNodes} xs={BACK_WALL_X} ys={[BACK_WALL_Y]} onOpenProduct={onOpenProduct} />
          <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-3.5 bg-[#C98F9C]" />
        </div>

        {/* Right wall — swings out from the corner toward the viewer. */}
        <div
          className="absolute bg-shop-wall shadow-[inset_-40px_0_60px_-10px_rgba(120,40,60,0.12)]"
          style={{
            left: 0,
            top: 0,
            width: DEPTH,
            height: WALL_H,
            transformOrigin: "0 0",
            transform: "rotateY(-90deg)",
          }}
        >
          <WallCards nodes={rightWallNodes} xs={RIGHT_WALL_X} ys={RIGHT_WALL_Y} onOpenProduct={onOpenProduct} />
          <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-3.5 bg-[#C98F9C]" />
        </div>

        {/* Floor — hinged flat off the back wall's own bottom edge. Empty
            now (see this file's own header comment) — kept as a plain,
            undecorated plane rather than removed outright, the same
            treatment D-78 originally gave the walls. */}
        <div
          className="absolute bg-shop-floor shadow-[inset_0_40px_60px_-10px_rgba(120,40,60,0.12)]"
          style={{
            left: -WIDTH,
            top: WALL_H,
            width: WIDTH,
            height: DEPTH,
            transformOrigin: "100% 0",
            transform: "rotateX(90deg)",
          }}
        />
      </div>
      {/* A real sibling of the anchor div above — not nested inside it at
          any level — so this has no 3D transform of its own and isn't
          carried along by the anchor's `transformStyle: preserve-3d`/
          `translateZ/rotateX/rotateY` chain the way a *descendant* of the
          anchor is, even one with no transform of its own (found in
          review, this PR's own CI run: a first attempt at a "flat 2D
          overlay" that was in fact still a child of the anchor div
          produced the exact same tiny, degenerate, unclickable box the
          floor's pagination controls originally had — being a plain
          element doesn't exempt a *descendant* of a 3D-transformed parent
          from that parent's own projection; only a true sibling does). A
          second attempt that correctly made it a sibling, but a *child*
          of the back wall plane instead, hit a different failure: the
          back wall and the floor are both still real 3D planes inside the
          same `preserve-3d` anchor, sorted by actual depth rather than
          DOM order, and at this control's particular screen position the
          floor's own content (one of the belts) was nearer the camera and
          intercepted its pointer events even though the button itself
          wasn't visibly hidden. Being a true, untransformed sibling of
          the *whole 3D scene* (this entire anchor div, not one plane
          inside it) sidesteps both problems: no perspective projection
          applies to it at all, and it paints after (so on top of) the
          preserve-3d subtree as one block, in ordinary DOM-order stacking
          — not depth-sorted against anything inside that subtree.

          Positioning still has to land inside whatever the camera is
          actually framing, which is on *every* project's viewport, not
          just this component's own 852px-tall box (this box is taller
          than most real viewports, so its own corners aren't reliable
          either). The "shop-wall" viewpoint (src/canvas/viewpoints.ts)
          uses zoom 1 and centres the camera on this box's own local
          (800, 450) — Board.tsx's camera transform is then a plain
          translate+uniform-scale (no perspective) applied *outside* this
          component's own `perspective` context, so an untransformed
          descendant's final screen position is simple affine math, not
          projective: local (x, y) maps to screen ((x-640)..(x+640),
          (y-360)..(y+360)) at a 1280×720 desktop viewport, but only
          ((x-195)..(x+195), (y-422)..(y+422)) at the narrowest configured
          project (e2e/playwright.config.ts's `mobile-safari`, iPhone 13,
          390×844) — the intersection across chromium/webkit (1280×720)
          and mobile-chrome/mobile-safari (Pixel 7/iPhone 13) is local
          x∈[605,995], y∈[90,810]. Centred horizontally at x=800 (`left-
          1/2 -translate-x-1/2`) and placed at y=700 keeps every control
          well inside that intersection on all four configured projects,
          confirmed by e2e/shop-geometry.spec.ts's own real-camera-frame
          and click-through assertions. docs/decisions.md D-84: the room's
          own "View all (wall)"/"View all (floor)" links (D-82) were
          removed on the owner's own direct instruction — they routed to
          `/list/shop-wall`/`/list/shop-floor`, a plain-text list page the
          owner doesn't want visitors sent to from here, regardless of the
          accessibility/SEO rationale D-82 gave for keeping it. Only the
          Prev/Next pagination pill remains. */}
      {totalPages > 1 && (
        <div
          className="absolute left-1/2 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-shop-ink/40 bg-white/90 px-3 py-1 font-body text-xs font-semibold text-shop-ink shadow"
          style={{ top: 700 }}
        >
          <button
            type="button"
            onClick={onPrevPage}
            disabled={page <= 0}
            aria-label="Previous products"
            className="disabled:opacity-40"
          >
            ←
          </button>
          <span>
            Page {page + 1} of {totalPages}
          </span>
          <button
            type="button"
            onClick={onNextPage}
            disabled={page >= totalPages - 1}
            aria-label="Next products"
            className="disabled:opacity-40"
          >
            →
          </button>
        </div>
      )}
    </div>
  );
}
