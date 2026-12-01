/**
 * Generic "rings and spirals" auto-layout for admin-managed canvas nodes
 * (Phase 4 T8, FR-8.11). Pure, no DOM/React — same golden-angle
 * phyllotaxis spiral formula `src/features/collage/lib/layout.ts`'s own
 * `phyllotaxisLayout` already uses for photos, but generalised for
 * arbitrary already-sized nodes (repositions x/y/rotation only — width
 * and height are the admin's own, kept exactly as given, never invented
 * from an aspect ratio the way the photo-specific version does).
 *
 * Lives here, not under `src/features/admin`: this is canvas-level
 * positioning math, the same category `math.ts`'s own camera formulas
 * are, not an admin-specific concern — `src/canvas` must never import
 * from `src/features` (this file's own folder rule), so the reverse
 * (collage reusing this, or this reusing collage's) would be the wrong
 * direction either way. Deliberately not shared code with collage's own
 * version: that one's size/tilt jitter is a specific "fanned stack"
 * aesthetic choice (docs/decisions.md D-62), not appropriate as a default
 * for arbitrary admin content — this one always returns `rotation: 0`,
 * a clean, predictable reset.
 */
export const GOLDEN_ANGLE_DEG = 137.50776;
export const DEFAULT_RADIUS_STEP = 200;

export interface AutoLayoutNode {
  id: string;
  width: number;
  height: number;
}

export interface AutoLayoutPosition {
  id: string;
  x: number;
  y: number;
  rotation: number;
}

export interface AutoLayoutOptions {
  centerX?: number;
  centerY?: number;
  radiusStep?: number;
}

/**
 * Places `nodes` (in the given order — the caller decides what order
 * means, e.g. `layer` then `id`) along a golden-angle spiral centred on
 * `centerX`/`centerY`, each node's own `x`/`y` positioned so its centre
 * (not its top-left corner) lands on the spiral point, using that node's
 * own width/height — so a wider node doesn't visually sit off-spiral the
 * way positioning by top-left corner would.
 */
export function phyllotaxisAutoLayout(
  nodes: AutoLayoutNode[],
  options: AutoLayoutOptions = {}
): AutoLayoutPosition[] {
  const { centerX = 0, centerY = 0, radiusStep = DEFAULT_RADIUS_STEP } = options;

  return nodes.map((node, index) => {
    const n = index + 1;
    const angleRad = (index * GOLDEN_ANGLE_DEG * Math.PI) / 180;
    const radius = radiusStep * Math.sqrt(n);
    const cx = centerX + radius * Math.cos(angleRad);
    const cy = centerY + radius * Math.sin(angleRad);

    return { id: node.id, x: cx - node.width / 2, y: cy - node.height / 2, rotation: 0 };
  });
}
