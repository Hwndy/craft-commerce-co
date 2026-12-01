import { useEffect, useState } from "react";

import { nearestViewpoint } from "@/canvas/nearestViewpoint";
import { useCameraStore } from "@/canvas/store";
import { cameraForViewpoint, getViewpoint, listViewpoints } from "@/canvas/viewpoints";
import { zoomAtViewportCenter, ZOOM_STEP_FACTOR } from "@/canvas/zoomControl";
import { IconButton } from "@/components/brand/IconButton";
import { Button } from "@/components/ui/button";

import { useCollageViewStore } from "./collageViewStore";
import { distinctShoots } from "./lib/shoots";
import { useCollagePhotos } from "./lib/useCollagePhotos";

const POLL_MS = 200;

/**
 * Fixed, screen-anchored chrome for the Collage screen only (shoot-filter
 * chips, zoom + Recentre) — docs/decisions.md D-45. The Circle/Diagonal-
 * strips toggle this used to render was removed per the client's own
 * feedback (D-71) — the collage is diagonal strips only now. Rendered as
 * a SIBLING of <Board> in Gallery.tsx, never a descendant,
 * never a descendant, for the same `position: fixed` containing-block
 * reason CanvasChrome is (D-44): Board's world div carries a `transform`,
 * which would otherwise drag this along with the camera instead of keeping
 * it screen-anchored.
 *
 * No top breadcrumb here — CanvasChrome's own top bar already names the
 * current region ("You are at: Collage"), so repeating it would just
 * duplicate text in the same corner. Every position below is chosen to
 * clear CanvasChrome's own fixed elements (its top bar, its bottom-20
 * minimap/Home, and its full-width guided-mode bottom bar), which render
 * at the same time this does and can't be told to make room.
 *
 * Polls the camera on an interval (not the React hook) to decide whether
 * the collage viewpoint is the nearest one, same reasoning as
 * CanvasChrome.tsx's own poll — this only needs to be roughly current, not
 * exact, and the hook would re-render every rAF frame during a flight/drag.
 */
export function CollageChrome() {
  const [isNearCollage, setIsNearCollage] = useState(false);
  const { data: photos } = useCollagePhotos();
  const activeShootId = useCollageViewStore((s) => s.activeShootId);
  const setActiveShootId = useCollageViewStore((s) => s.setActiveShootId);

  useEffect(() => {
    const interval = window.setInterval(() => {
      // Read fresh each tick, not once at mount: listViewpoints() returns
      // the small static fallback (landing/gallery/collage only) until the
      // DB-backed cache loads, and a stale mount-time snapshot would never
      // pick that up — CanvasChrome's own poll reads it fresh for the same
      // reason.
      const viewpoints = listViewpoints();
      const { camera, viewport } = useCameraStore.getState();
      const current = nearestViewpoint(camera, viewpoints, viewport.width, viewport.height);
      setIsNearCollage(current?.key === "collage");
    }, POLL_MS);
    return () => window.clearInterval(interval);
  }, []);

  if (!isNearCollage) return null;

  const shoots = distinctShoots(photos ?? []);

  return (
    <div className="pointer-events-none fixed inset-0 z-[55] font-body text-sm text-shop-ink">
      {shoots.length > 1 && (
        // Client feedback, 18 Nov 2026 (docs/decisions.md): "the all, Lagos
        // & London buttons should be on the same side as the recentre and
        // zoom buttons... keep all buttons tucked neatly to the bottom
        // right corner" — confirmed in the client's own phone recordings
        // (both portrait and landscape): this row sat bottom-left while
        // the zoom/Recentre cluster below sat bottom-right, opposite
        // corners. Moved to right-4, stacked directly above that cluster
        // (bottom-48 already clears it without changing any offsets) —
        // CanvasChrome's minimap this used to dodge is on the *left*
        // (bottom-20 left-4), so it no longer needs avoiding; this now
        // only needs to clear CanvasChrome's Home button (bottom-20
        // right-4) and the zoom/Recentre row directly below (bottom-36
        // right-4), which it already does.
        //
        // Client feedback, 21 Nov 2026 (docs/decisions.md D-80): bg-shop-
        // cream/90, not bg-background/80 — same translucent-panel-over-
        // white-board idea the original D-61 fix established (a dark panel
        // was needed then because the pills' own gold text failed contrast
        // directly on white), just with the panel and the pills both
        // light now instead of both dark. A thin shop-ink/10 border keeps
        // the pale cream panel visually distinct from the white board
        // behind it, since a light panel alone doesn't separate from a
        // light board the way the old dark one did.
        <div
          data-collage-chrome
          className="pointer-events-auto absolute bottom-48 right-4 flex max-w-[calc(100vw-2rem)] flex-wrap items-center justify-end gap-1.5 rounded-full border border-shop-ink/10 bg-shop-cream/90 p-1.5 backdrop-blur-sm"
        >
          <Button
            type="button"
            variant={activeShootId === null ? "chrome-pill" : "chrome-pill-outline"}
            size="sm"
            onClick={() => setActiveShootId(null)}
          >
            All
          </Button>
          {shoots.map((shoot) => (
            <Button
              key={shoot.id}
              type="button"
              variant={activeShootId === shoot.id ? "chrome-pill" : "chrome-pill-outline"}
              size="sm"
              onClick={() => setActiveShootId(shoot.id)}
            >
              {shoot.title}
            </Button>
          ))}
        </div>
      )}

      {/* Stacked above CanvasChrome's Home (bottom-20 right-4), not beside
       * it. Same bg-shop-cream/90 backing as the shoot-filter row above,
       * and for the same reason — this cluster had none either. */}
      <div
        data-collage-chrome
        className="pointer-events-auto absolute bottom-36 right-4 flex items-center gap-2 rounded-full border border-shop-ink/10 bg-shop-cream/90 p-1.5 backdrop-blur-sm"
      >
        <IconButton variant="chrome-pill-outline" aria-label="Zoom out" size="sm" onClick={() => zoomAtViewportCenter(1 / ZOOM_STEP_FACTOR)}>
          −
        </IconButton>
        <IconButton variant="chrome-pill-outline" aria-label="Zoom in" size="sm" onClick={() => zoomAtViewportCenter(ZOOM_STEP_FACTOR)}>
          +
        </IconButton>
        {/* Not labelled "Home": CanvasChrome already has a real "Home" button
         * (flies to landing) visible at the same time — this one only
         * recentres on the collage itself, so it needs its own name both
         * for clarity and so the two aren't accessible-name-ambiguous. */}
        <Button
          type="button"
          variant="chrome-pill"
          size="sm"
          onClick={() => {
            const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
            // cameraForViewpoint, not the raw viewpoint: "collage" is a
            // centred region now (docs/decisions.md D-98) — flying to its
            // literal x/y/zoom as a top-left corner would land wrong.
            const { viewport, flyTo } = useCameraStore.getState();
            void flyTo(cameraForViewpoint(getViewpoint("collage"), viewport), { reducedMotion });
          }}
        >
          Recentre
        </Button>
      </div>
    </div>
  );
}
