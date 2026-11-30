/**
 * Collage layout: deterministic photo positions in world units. Pure, no
 * DOM/React — docs/00-product-brief.md FR-3.1 ("circular / spherical
 * collage... diagonal strips kept as an alternate layout setting") and
 * docs/02-canvas-spec.md's phyllotaxis formula (`angle = i * 137.508°`,
 * `radius = c * sqrt(i)`, tilt seeded from the photo id within about ±8°,
 * small size variation).
 *
 * Determinism matters here specifically: the same photo ids, in the same
 * order, must always produce the same layout (no `Math.random`) — that's
 * what keeps focus/keyboard navigation and e2e assertions stable across
 * renders, and what "seeded from the photo id" means for tilt/size jitter.
 */
import type { Rect } from "@/canvas/types";

export const GOLDEN_ANGLE_DEG = 137.50776;
// Tuned so neighbouring photos (even at max size jitter, ~1.12 * baseSize)
// don't overlap — the minimum pairwise distance between any two phyllotaxis
// points turns out to be set by the first couple of indices and doesn't
// shrink as more photos are added, so one constant works for any count.
// radiusStep=200 keeps a comfortable ~30% gap over the worst-case diameter
// at baseSize=220 (found by sampling candidate steps; see T8/T9's commit).
export const DEFAULT_RADIUS_STEP = 200;
export const DEFAULT_BASE_SIZE = 220;
export const DEFAULT_TILT_RANGE_DEG = 8;
export const DEFAULT_SIZE_JITTER = 0.12;

// "strips" mode groups photos into cascading, overlapping stacks — the
// owner's own Freeform sketch ("IDEA 1 for PICTURE LAYOUT"): roughly six
// stacks of ~20 photos each, fanned out diagonally so each stack reads as
// one dense pile, not an evenly-spaced grid (found from the owner's own
// walkthrough recording, not guessed — see docs/decisions.md D-62).
export const DEFAULT_ITEMS_PER_STACK = 20;
export const DEFAULT_STACK_TILT_DEG = -6;
export const DEFAULT_STACK_TILT_JITTER_DEG = 3;
// Client feedback, 30 Nov 2026 (docs/decisions.md): re-sent the exact same
// "IDEA 1" reference image again (D-62/D-79 already cite it) and said the
// photos still block each other — "each photos not blocking the other
// photo". D-79's own "more spacing" pass (16 → 22/18) turned out not to be
// nearly enough: at baseSize=220, 22/18px is only a ~10% reveal per card,
// nowhere near the reference's own clearly-legible ~30%+ per-card reveal.
// Checked directly, not re-guessed a third time: rendered this exact
// layout math (a small standalone HTML/JS mirror of this function, no
// React/Supabase needed) at both the old and new values and compared the
// screenshots side by side against the reference image before picking
// these — not just raising the pixel count again on faith. 70/58 (≈32%
// of baseSize, keeping the same X:Y aspect ratio as D-79's own 22:18) is
// the first setting that actually read as "clearly stacked, not blocking"
// against the reference. These stay the *desktop* defaults — see
// DEFAULT_MOBILE_STACK_OFFSET_X/Y below for why a real CI run (not this
// sandbox's own chromium-only checks) found 70/58 breaks on narrow
// viewports.
export const DEFAULT_STACK_OFFSET_X = 70;
export const DEFAULT_STACK_OFFSET_Y = 58;
// A later, direct fix (same 30 Nov 2026 client-review round): the 70/58
// reveal above shipped and immediately failed real CI's e2e suite on
// mobile-chrome/mobile-safari — this sandbox has no way to run against
// the real seeded 8-photo fixture (needs a local Supabase stack), so this
// specific failure mode was never caught before pushing. Root cause,
// reproduced directly with a small Playwright harness mirroring
// stripsLayout's own output and the real e2e test's own hit-testing
// logic (e2e/photo-viewer.spec.ts's `clickAnUnobstructedPhoto`): a stack
// paints each later card over the one before it, so with 8 photos in one
// stack (< itemsPerStack, all land in stack 0) and an offset smaller than
// half a card's width, *every* card's own centre point ends up covered by
// the next one — the *only* card ever guaranteed clickable is the very
// last one painted (nothing sits on top of it). At 70/58, that last
// card's own centre lands ~690px from the stack's origin — comfortably
// on-screen on a 1280px desktop viewport, but past the right edge of a
// 390–412px-wide phone viewport entirely, so `elementFromPoint` returns
// null for it and nothing else is reachable either. Swept the same real
// harness across offset values on both the narrowest configured mobile
// viewports (iPhone 13, 390×664; Pixel 7, 412×839) to find where it
// breaks: anything above ~26/22 fails iPhone 13 specifically (the
// narrowest of the two). 24/20 is the mobile-only value used below, one
// notch below that measured ceiling for margin — a real device a few
// pixels narrower than either configured project shouldn't flip this
// back to broken. Not a guess at "what else might regress": this is the
// *same* property (today's own synthetic photo count) the existing e2e
// suite already checks, just verified locally first instead of finding
// out from CI a second time.
export const DEFAULT_MOBILE_STACK_OFFSET_X = 24;
export const DEFAULT_MOBILE_STACK_OFFSET_Y = 20;
// Stacks themselves are arranged in a grid, spaced far enough apart that
// one stack's fanned footprint (baseSize + (itemsPerStack-1)*offset) never
// reaches its neighbour's. Scaled up along with the much bigger offsets
// above, not left at their old values: at itemsPerStack=20, the footprint
// went from baseSize+19*22=638 (old) to baseSize+19*70=1550 (new)
// horizontally, and baseSize+19*18=562 to baseSize+19*58=1322 vertically —
// the old 780/680 spacing would now collide stacks into each other.
// 1700/1470 keeps roughly the same ~150px clearance margin the old values
// had, confirmed by rendering the full stack grid and checking by eye for
// any stack's own fanned footprint reaching its neighbour's.
export const DEFAULT_STACK_COL_SPACING = 1700;
export const DEFAULT_STACK_ROW_SPACING = 1470;
// Client-review round (docs/decisions.md): "why is the gallery and shop
// overlapping" — the owner found the Collage and the Shop sitting in the
// same frame on the real preview. "collage" and "shop-wall" are two
// `Region`s on one shared world-space canvas (src/canvas/viewpoints.ts),
// only 2400 world-units apart on the Y axis (centerY -1200 vs 1200).
// Computed, not guessed: a single stack's own vertical reach at the new
// 58px-per-card offset (baseSize + 19*58 ≈ 1322, same number the comment
// above derives) already eats more than half of the room between the two
// regions' own clear edges (~1750 units, after `DEFAULT_STACK_ORIGIN_INSET`
// and `Collage.tsx`'s own `REGION_PADDING`) — so a *second* grid row
// cannot be spaced far enough from the first to avoid colliding with the
// Shop, no matter the row spacing: fitting two such rows needs roughly
// 2*1322=2644 units, more than the entire 1750-unit gap has to give.
// This was never reachable by the CI fixture (8 photos, one stack) or
// this file's own D-87/D-88 sandbox checks, only by a real catalogue large
// enough to need a second row (60+ photos at the old `stacksPerRow=3`).
// Fixed at the owner's own choice (asked directly, three real options; a
// second row at any spacing, or moving the Shop itself, were the other
// two): stacks now only ever grow *sideways*, never wrapping into a new
// row — `DEFAULT_STACKS_PER_ROW = Infinity` makes `stackIndex % Infinity`
// and `Math.floor(stackIndex / Infinity)` resolve to `stackIndex` and `0`
// respectively (ordinary floating-point semantics, not a special case in
// this file's own math below), so every stack lands in row 0 forever,
// regardless of catalogue size — the Collage's own Y-extent is now fixed
// at row 0's own footprint permanently, however many stacks exist, and
// growth only ever happens in X, an axis the Shop's own region doesn't
// occupy. `DEFAULT_STACK_ROW_SPACING` stays defined and still works
// exactly as before for a caller that passes its own finite
// `stacksPerRow` (e.g. this file's own tests still exercise the grid
// math directly) — only the *default* behaviour changed.
export const DEFAULT_STACKS_PER_ROW = Infinity;
// The real root cause of a CI-only obstruction failure (docs/decisions.md's
// "seventh correction" — found after two earlier, wrong diagnoses chasing
// a "camera race" that never existed): "collage" is deliberately NOT a
// centred region (src/canvas/viewpoints.ts's own CENTERED_REGION_KEYS
// comment — Gallery/Collage's `centerX`/`centerY` land as the camera's raw
// *top-left*, not its centre, already-tested/intentional). Every stack's
// first card (withinStack=0) used to sit exactly AT that top-left corner,
// with only a small, always-positive offset (stackOffsetX/Y * up to
// itemsPerStack-1) separating the rest of the stack from it — nowhere near
// enough to clear even one card's own half-width/half-height, so every
// card in a small stack ended up straddling the viewport's edge, mostly
// off-screen. phyllotaxisLayout's circular spread happened to still leave
// some points comfortably on-screen by sheer luck (it spans in every
// direction from the centre as radius grows); stripsLayout's own small,
// always-positive cascade never had that luck. Insets every stack's own
// origin into the visible area by enough to clear the largest jittered
// card's own half-size (baseSize * max size-jitter factor / 2, ≈123 at the
// defaults below) plus a safety margin that also clears CanvasChrome's
// own top bar (~68px tall) for the very first card, not just the
// viewport's bare edge.
export const DEFAULT_STACK_ORIGIN_INSET = 200;

export type CollageLayoutMode = "circular" | "strips";

export interface CollageLayoutPhoto {
  id: string;
  /** width / height; defaults to 1 (square) if unknown. */
  aspectRatio: number;
}

export interface CollageNodeLayout {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

export interface CollageLayoutOptions {
  mode?: CollageLayoutMode;
  centerX?: number;
  centerY?: number;
  baseSize?: number;
  sizeJitter?: number;
  /** circular only */
  radiusStep?: number;
  tiltRangeDeg?: number;
  /** strips only */
  itemsPerStack?: number;
  stackTiltDeg?: number;
  stackTiltJitterDeg?: number;
  stackOffsetX?: number;
  stackOffsetY?: number;
  stacksPerRow?: number;
  stackColSpacing?: number;
  stackRowSpacing?: number;
  stackOriginInset?: number;
}

/**
 * Deterministic pseudo-random value in [0, 1) from an id + salt, via
 * FNV-1a. No `Math.random` — the same id and salt always give the same
 * value, which is what "tilt seeded from the photo id" requires.
 */
function hashUnitInterval(id: string, salt: string): number {
  const input = `${id}:${salt}`;
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967296;
}

function sizeFromAspect(aspectRatio: number, longEdge: number): { width: number; height: number } {
  const aspect = aspectRatio > 0 ? aspectRatio : 1;
  return aspect >= 1
    ? { width: longEdge, height: longEdge / aspect }
    : { width: longEdge * aspect, height: longEdge };
}

/** FR-3.1's primary layout: a golden-angle (phyllotaxis) spiral. */
export function phyllotaxisLayout(
  photos: CollageLayoutPhoto[],
  options: CollageLayoutOptions = {}
): CollageNodeLayout[] {
  const {
    centerX = 0,
    centerY = 0,
    radiusStep = DEFAULT_RADIUS_STEP,
    baseSize = DEFAULT_BASE_SIZE,
    tiltRangeDeg = DEFAULT_TILT_RANGE_DEG,
    sizeJitter = DEFAULT_SIZE_JITTER,
  } = options;

  return photos.map((photo, index) => {
    const n = index + 1;
    const angleRad = (index * GOLDEN_ANGLE_DEG * Math.PI) / 180;
    const radius = radiusStep * Math.sqrt(n);
    const cx = centerX + radius * Math.cos(angleRad);
    const cy = centerY + radius * Math.sin(angleRad);

    const sizeFactor = 1 + (hashUnitInterval(photo.id, "size") * 2 - 1) * sizeJitter;
    const { width, height } = sizeFromAspect(photo.aspectRatio, baseSize * sizeFactor);
    const rotation = (hashUnitInterval(photo.id, "tilt") * 2 - 1) * tiltRangeDeg;

    return { id: photo.id, x: cx - width / 2, y: cy - height / 2, width, height, rotation };
  });
}

/**
 * FR-3.1's alternate layout setting ("Idea 1"): photos grouped into
 * cascading, overlapping stacks — each stack a diagonal fan of up to
 * `itemsPerStack` cards, stacks themselves arranged in a grid. Later cards
 * in a stack get a later array index, so they paint over earlier ones in
 * `NodeLayer`'s own DOM-order stacking (no explicit z-index needed) — the
 * fanned-deck look depends on that painting order.
 */
export function stripsLayout(
  photos: CollageLayoutPhoto[],
  options: CollageLayoutOptions = {}
): CollageNodeLayout[] {
  const {
    centerX = 0,
    centerY = 0,
    baseSize = DEFAULT_BASE_SIZE,
    sizeJitter = DEFAULT_SIZE_JITTER,
    itemsPerStack = DEFAULT_ITEMS_PER_STACK,
    stackTiltDeg = DEFAULT_STACK_TILT_DEG,
    stackTiltJitterDeg = DEFAULT_STACK_TILT_JITTER_DEG,
    stackOffsetX = DEFAULT_STACK_OFFSET_X,
    stackOffsetY = DEFAULT_STACK_OFFSET_Y,
    stacksPerRow = DEFAULT_STACKS_PER_ROW,
    stackColSpacing = DEFAULT_STACK_COL_SPACING,
    stackRowSpacing = DEFAULT_STACK_ROW_SPACING,
    stackOriginInset = DEFAULT_STACK_ORIGIN_INSET,
  } = options;

  return photos.map((photo, index) => {
    const stackIndex = Math.floor(index / itemsPerStack);
    const withinStack = index % itemsPerStack;
    const stackCol = stackIndex % stacksPerRow;
    const stackRow = Math.floor(stackIndex / stacksPerRow);

    const sizeFactor = 1 + (hashUnitInterval(photo.id, "size") * 2 - 1) * sizeJitter;
    const { width, height } = sizeFromAspect(photo.aspectRatio, baseSize * sizeFactor);

    const stackOriginX = centerX + stackOriginInset + stackCol * stackColSpacing;
    const stackOriginY = centerY + stackOriginInset + stackRow * stackRowSpacing;
    const cx = stackOriginX + withinStack * stackOffsetX;
    const cy = stackOriginY + withinStack * stackOffsetY;
    const tiltJitter = (hashUnitInterval(photo.id, "tilt") * 2 - 1) * stackTiltJitterDeg;

    return {
      id: photo.id,
      x: cx - width / 2,
      y: cy - height / 2,
      width,
      height,
      rotation: stackTiltDeg + tiltJitter,
    };
  });
}

export function layoutCollage(
  photos: CollageLayoutPhoto[],
  options: CollageLayoutOptions = {}
): CollageNodeLayout[] {
  return options.mode === "strips" ? stripsLayout(photos, options) : phyllotaxisLayout(photos, options);
}

/**
 * The ids sharing `openId`'s own strips stack — same `itemsPerStack`
 * grouping as `stripsLayout` above (contiguous chunks of the *full*,
 * unfiltered photo-id order), so the full-screen viewer can cycle within
 * just that stack/column instead of every published photo (docs/
 * decisions.md D-71, client feedback: "each column will have its own
 * cycle, they should not be grouped"). `photoIds` must be in the same
 * order `stripsLayout` received them in, or the grouping won't match what
 * was actually rendered. Falls back to the full list if `openId` isn't
 * found in it at all (nothing to scope to).
 */
export function photoIdsInSameStack(
  photoIds: string[],
  openId: string,
  itemsPerStack: number = DEFAULT_ITEMS_PER_STACK
): string[] {
  const index = photoIds.indexOf(openId);
  if (index === -1) return photoIds;
  const stackStart = Math.floor(index / itemsPerStack) * itemsPerStack;
  return photoIds.slice(stackStart, stackStart + itemsPerStack);
}

/** The world-space bounding box of a layout, for sizing the collage Region. */
export function collageBoundingBox(layouts: CollageNodeLayout[]): Rect {
  if (layouts.length === 0) return { x: 0, y: 0, width: 0, height: 0 };

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const layout of layouts) {
    minX = Math.min(minX, layout.x);
    minY = Math.min(minY, layout.y);
    maxX = Math.max(maxX, layout.x + layout.width);
    maxY = Math.max(maxY, layout.y + layout.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}
