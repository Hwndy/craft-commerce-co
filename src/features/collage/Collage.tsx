import { useEffect, useMemo, useRef, useState } from "react";

import { NodeLayer } from "@/canvas/NodeLayer";
import { Region } from "@/canvas/Region";
import type { CanvasNode, Rect } from "@/canvas/types";
import { useIsMobile } from "@/hooks/use-mobile";

import { useCollageViewStore } from "./collageViewStore";
import {
  collageBoundingBox,
  DEFAULT_MOBILE_STACK_OFFSET_X,
  DEFAULT_MOBILE_STACK_OFFSET_Y,
  layoutCollage,
} from "./lib/layout";
import type { CollagePhoto } from "./lib/queries";
import { useCollagePhotos } from "./lib/useCollagePhotos";
import { PhotoThumbnail } from "./PhotoThumbnail";

export interface CollageNode extends CanvasNode {
  photo: CollagePhoto;
}

export interface CollageProps {
  centerX: number;
  centerY: number;
  onOpenPhoto?: (id: string) => void;
}

const EMPTY_REGION_SIZE = 800;
const REGION_PADDING = 200;

// The owner's own "strips" sketch (docs/decisions.md D-62): clicking a
// photo should visibly rise up out of its stack before the full-screen
// viewer opens, not just jump straight there. AGENTS.md rule 6: reduced
// motion is a requirement, so a visitor who prefers it skips straight to
// opening.
export const RISE_DURATION_MS = 180;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
}

/**
 * The Gallery's circular photo collage (docs/00-product-brief.md FR-3.1,
 * FR-3.2, FR-3.7). Lays out whatever published photos exist via
 * lib/layout.ts's phyllotaxis spiral, builds one CanvasNode per photo, and
 * renders them through T3's NodeLayer so culling and level-of-detail are
 * free. DOM nodes, not PixiJS — see docs/decisions.md for why (placeholder
 * photo counts are far under the spec's ~300-image/50fps threshold).
 *
 * Layout positions are always computed from *every* published photo, never
 * just the shoot-filtered subset (docs/decisions.md D-45) — so switching
 * the active shoot only shows/hides nodes, it never reflows the ones that
 * stay visible, and the Region's own world bounds (and therefore the
 * minimap/camera limits) don't change as the filter changes either.
 *
 * Diagonal strips only (docs/decisions.md D-71, client feedback) — the
 * "circular" phyllotaxis layout and its Circle/Diagonal-strips toggle were
 * removed; this always lays out in "strips" mode now.
 */
export function Collage({ centerX, centerY, onOpenPhoto }: CollageProps) {
  const { data: photos } = useCollagePhotos();
  const activeShootId = useCollageViewStore((s) => s.activeShootId);
  const isMobile = useIsMobile();
  const [risingId, setRisingId] = useState<string | null>(null);
  // Found in review (Greptile, PR #5): a second activation within
  // RISE_DURATION_MS (a double-click, or clicking a different photo before
  // the first one finishes rising) started a second, independent timer
  // rather than replacing the first — both eventually fired onOpenPhoto,
  // pushing two viewer entries into history. Tracked in a ref (not state)
  // so handleOpen can always see the *current* pending timer, including
  // one started earlier in the very same render.
  const riseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (riseTimerRef.current != null) window.clearTimeout(riseTimerRef.current);
    };
  }, []);

  function handleOpen(id: string) {
    if (!onOpenPhoto) return;
    if (riseTimerRef.current != null) {
      window.clearTimeout(riseTimerRef.current);
      riseTimerRef.current = null;
    }
    if (prefersReducedMotion()) {
      onOpenPhoto(id);
      return;
    }
    setRisingId(id);
    riseTimerRef.current = window.setTimeout(() => {
      riseTimerRef.current = null;
      setRisingId(null);
      onOpenPhoto(id);
    }, RISE_DURATION_MS);
  }

  const { nodes, rect } = useMemo(() => {
    const emptyRect: Rect = {
      x: centerX - EMPTY_REGION_SIZE / 2,
      y: centerY - EMPTY_REGION_SIZE / 2,
      width: EMPTY_REGION_SIZE,
      height: EMPTY_REGION_SIZE,
    };
    if (!photos || photos.length === 0) {
      return { nodes: [] as CollageNode[], rect: emptyRect };
    }

    // Mobile gets its own, smaller stack offset (docs/decisions.md): the
    // desktop defaults' own generous reveal pushes a stack's last (and
    // only guaranteed-clickable — see lib/layout.ts's own comment on
    // DEFAULT_MOBILE_STACK_OFFSET_X/Y) card off the edge of a real phone
    // viewport, found only once the real e2e suite ran it against the
    // seeded fixture.
    const layouts = layoutCollage(
      photos.map((photo) => ({
        id: photo.id,
        aspectRatio: photo.media.width && photo.media.height ? photo.media.width / photo.media.height : 1,
      })),
      {
        centerX,
        centerY,
        mode: "strips",
        ...(isMobile
          ? { stackOffsetX: DEFAULT_MOBILE_STACK_OFFSET_X, stackOffsetY: DEFAULT_MOBILE_STACK_OFFSET_Y }
          : {}),
      }
    );
    const layoutById = new Map(layouts.map((layout) => [layout.id, layout]));

    const nodes: CollageNode[] = photos
      .filter((photo) => activeShootId == null || photo.shoot.id === activeShootId)
      .map((photo) => {
        const layout = layoutById.get(photo.id)!;
        return {
          id: photo.id,
          region: "collage",
          type: "image",
          x: layout.x,
          y: layout.y,
          width: layout.width,
          height: layout.height,
          rotation: layout.rotation,
          layer: 0,
          zoomMin: 0,
          zoomMax: Number.POSITIVE_INFINITY,
          photo,
        };
      });

    const bbox = collageBoundingBox(layouts);
    const rect: Rect = {
      x: bbox.x - REGION_PADDING,
      y: bbox.y - REGION_PADDING,
      width: bbox.width + REGION_PADDING * 2,
      height: bbox.height + REGION_PADDING * 2,
    };
    return { nodes, rect };
  }, [photos, centerX, centerY, activeShootId, isMobile]);

  return (
    <Region id="collage" title="Collage" x={rect.x} y={rect.y} width={rect.width} height={rect.height}>
      <NodeLayer
        nodes={nodes}
        renderNode={(node, lod) => {
          const isRising = node.id === risingId;
          return (
            // Client feedback, 21 Nov 2026 (docs/decisions.md D-79): "on
            // hover, those pictures should pop up from the stack... it
            // should pop up properly" — PhotoThumbnail.tsx's own
            // hover:-translate-y lift already ran, but with no z-index
            // change it only visually cleared a stack's *later* neighbours
            // if the hovered card was already on top in paint order;
            // anything earlier in the stack stayed covered by the cards
            // painted over it, which doesn't read as "popping up" at all.
            // hover:z-20 (above isRising's own z-10, so the rare case of
            // hovering mid-rise still favours the rise) fixes that at the
            // one level where it actually works — z-index only resolves
            // between siblings in the same stacking context, which is this
            // wrapper, not PhotoThumbnail's own button nested inside it.
            //
            // focus-within:z-30 — found in review (CodeRabbit, PR #31):
            // hover:z-20 alone raises a hovered card over *every* sibling,
            // including one that currently holds keyboard focus — a mouse
            // user hovering a neighbour while tabbing through the grid
            // could paint straight over the focus-visible ring on the
            // card the keyboard is actually on. A plain two-rule
            // `hover:z-20 focus-within:z-30` doesn't reliably fix this:
            // checked directly in the real built CSS (not assumed from
            // memory of Tailwind's variant order) that `.hover\:z-20` is
            // emitted *after* `.focus-within\:z-30`, so hover would still
            // win on specificity-tie/source-order when both match at
            // once. `[&:hover:not(:focus-within)]` sidesteps needing that
            // order at all — the hover rule only ever applies when the
            // wrapper *isn't* focus-within, so the two can never compete.
            <div
              className="focus-within:z-30 [&:hover:not(:focus-within)]:z-20"
              style={{
                position: "absolute",
                left: node.x - rect.x,
                top: node.y - rect.y,
                width: node.width,
                height: node.height,
                transform: isRising
                  ? `rotate(${node.rotation}deg) translateY(-28px) scale(1.08)`
                  : `rotate(${node.rotation}deg)`,
                transition: `transform ${RISE_DURATION_MS}ms ease-out`,
                zIndex: isRising ? 10 : undefined,
              }}
            >
              <PhotoThumbnail photo={node.photo} lod={lod} onOpen={onOpenPhoto ? () => handleOpen(node.photo.id) : undefined} />
            </div>
          );
        }}
      />
    </Region>
  );
}
