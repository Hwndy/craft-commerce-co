import { cameraCenter, cameraFromCenter } from "./math";
import type { Camera, Viewpoint } from "./types";

/**
 * Static fallback registry — used until `useViewpointsQuery()` (lib/
 * useViewpoints.ts) loads the real `viewpoints` table (migration 0002)
 * and calls `setViewpointsCache`, and again if that query ever fails
 * (offline, etc.). Keeps `landing`/`gallery` at the exact positions Phase
 * 1's entry sequence and gate flow were verified against, so this can
 * never silently move the camera somewhere those tests don't expect.
 * `collage` is included too (matching supabase/seed.sql exactly): CanvasChrome's
 * minimap/region-tab row (rendered unconditionally alongside Collage)
 * calls `listViewpoints()` synchronously at mount, before the real query
 * can possibly have resolved yet — Gallery.tsx's own `<Collage>` call no
 * longer reads this entry directly (see COLLAGE_CONTENT_ORIGIN below,
 * docs/decisions.md D-98), but CanvasChrome still needs a real "collage"
 * entry to exist in whatever registry is active at that first render.
 * `shop-wall`/`shop-floor` are here for the exact same reason (T2): Gallery
 * renders both ShopRegion instances unconditionally alongside Collage, so
 * their `getViewpoint()` calls are just as synchronous and would otherwise
 * throw "Unknown viewpoint" on any render before ViewpointsBootstrap's
 * query resolves (a real crash, not a stale-camera-position question —
 * found in review). `shop` itself is deliberately left out: nothing calls
 * `getViewpoint("shop")` synchronously at render time today.
 * `contact` (T6) is here for the same reason again — Gallery renders it
 * unconditionally too, and `/contact`'s own redirect (App.tsx) calls
 * `getViewpoint("contact")` on mount. `about` was here for the same
 * reason until docs/decisions.md D-71's Step 9 removed the About region
 * outright — the seal now holds the board's "middle" spot everything
 * else is centred around.
 *
 * `sortOrder` values here are fallback-only — they only need to preserve
 * *relative* order among the handful of keys actually present (there's no
 * `shop` entry, so this registry's own numbering is already a compacted
 * subset, not a mirror of supabase/seed.sql's absolute numbers). Once the
 * real query resolves, `setViewpointsCache` below replaces this whole
 * object outright, seed.sql's own values and all — these never cross over
 * (noted in review, CodeRabbit, PR #3).
 *
 * `getViewpoint`/`listViewpoints` stay synchronous so every existing call
 * site (event handlers, non-component code like useBoardKeyboard.ts) keeps
 * working unchanged — only the data source behind them changes.
 */
const fallbackViewpoints: Record<string, Viewpoint> = {
  landing: {
    key: "landing",
    label: "Landing",
    x: 0,
    y: 0,
    zoom: 1,
    sortOrder: 0,
    inGuidedPath: true,
  },
  gallery: {
    key: "gallery",
    label: "Gallery",
    x: -2000,
    y: -1200,
    zoom: 1,
    sortOrder: 1,
    inGuidedPath: true,
  },
  collage: {
    key: "collage",
    label: "Collage",
    // Client feedback (docs/decisions.md D-98): a straight zoom bump to 2
    // (keeping this a raw top-left corner, like every other non-centred
    // region) broke mobile photo clickability — the mobile strips
    // layout's own stack-origin inset and offsets already use almost the
    // entire narrowest configured viewport's width at zoom 1. Fixed
    // properly: "collage" now joins CENTERED_REGION_KEYS below, and this
    // x/y is a CAMERA CENTRE (not the content's own layout origin — that
    // stays the fixed COLLAGE_CONTENT_ORIGIN Gallery.tsx now uses
    // directly, unchanged, so every already-verified photo position is
    // untouched). This x/y/zoom were solved for, not guessed: a small
    // standalone harness (same technique as D-79/D-80) computed the
    // seeded 8-photo fixture's one guaranteed-unobstructed card (the
    // stack's last, at world (2000+200+7*offsetX, -1200+200+7*offsetY)
    // from COLLAGE_CONTENT_ORIGIN) and swept candidate (centre, zoom)
    // pairs against every configured viewport (390×664, 412×839,
    // 1280×720) for the one maximising the worst-case margin to any
    // screen edge. zoom 2 only just barely fit (≈0px margin once
    // CanvasChrome's own chrome bars are allowed for) — 1.5 leaves a
    // comfortable ~46-106px margin on every configured project.
    x: 2362,
    y: -736,
    zoom: 1.5,
    sortOrder: 2,
    inGuidedPath: true,
  },
  "shop-wall": {
    key: "shop-wall",
    label: "The Shop",
    x: 2000,
    y: 1200,
    zoom: 1,
    sortOrder: 3,
    inGuidedPath: true,
  },
  // Points at the exact same spot as "shop-wall" (docs/decisions.md D-71's
  // "sixth correction") — the Shop room is one continuous scene now, not
  // two separately-mounted copies 1200 units apart, so there's nothing
  // distinct left at this viewpoint's old position to fly to. Client
  // feedback, 18 Nov 2026 (D-78): the room's own wall/floor *labels* are
  // gone too now ("merge wall+floor into one shop space") — keeping this
  // as a second guided-path stop right next to "shop-wall" would fly a
  // guided visitor to the exact same camera position twice in a row under
  // two different names, which reads as a glitch now that there's nothing
  // visually distinct left to arrive at. `inGuidedPath: false` drops it
  // from Next/Previous and the bottom region-tab row (guidedPathViewpoints
  // filters on exactly this flag) without deleting the row outright — the
  // key is kept for /list/shop-floor's own uncapped product list
  // (ShopRegion.tsx/ListRegion.tsx still categorise and query products by
  // it) and for CENTERED_REGION_KEYS below, neither of which is a
  // guided-path concern. The minimap is a separate case: it renders every
  // viewpoint from `listViewpoints()`, guided or not, so this flag alone
  // wouldn't stop it drawing a second, perfectly overlapping clickable
  // rect at this same (x, y) — CanvasChrome.tsx's own
  // `dedupeByPosition` handles that directly, by position, not by this
  // flag (found in review, CodeRabbit, PR #30).
  "shop-floor": {
    key: "shop-floor",
    label: "Shop (floor)",
    x: 2000,
    y: 1200,
    zoom: 1,
    sortOrder: 4,
    inGuidedPath: false,
  },
  contact: {
    key: "contact",
    label: "Contact",
    x: -2000,
    y: 1200,
    zoom: 1,
    sortOrder: 5,
    inGuidedPath: true,
  },
};

/**
 * A wide, zoomed-out "see the whole board" camera centre (docs/
 * decisions.md D-71, client feedback 14 Nov 2026, Step 6: "land somewhere
 * that shows the whole layout, not just the Gallery quadrant"). Not a
 * `viewpoints` table row — it's not a place anything flies *to* via the
 * guided path, minimap click, or Home button, just the landing camera
 * Gallery.tsx uses once the gate unlocks, so it doesn't belong in the same
 * registry as the real, admin-managed board regions (no migration/pgTAP/
 * minimap-rectangle implications this way).
 *
 * Centre (0, 600) and zoom 0.18 are a fixed approximation of the four
 * main quadrants' own centres after this step's reposition — gallery
 * (-2000,-1200), collage's own content (2000,-1200, COLLAGE_CONTENT_ORIGIN
 * below — not collage's own viewpoint x/y, a camera centre since
 * docs/decisions.md D-98 and well short of this overview's own extreme
 * zoom-out to matter), shop (2000,1800), contact (-2000,1200) — not a
 * live `fitRectToViewport` fit. Treated as a centred point exactly like
 * `contact`/`shop-wall`/`shop-floor` above — pass it through
 * `cameraFromCenter`, never used as a raw camera position.
 */
export const OVERVIEW_VIEWPOINT: Viewpoint = {
  key: "overview",
  label: "Overview",
  x: 0,
  y: 600,
  zoom: 0.18,
  sortOrder: -1,
  inGuidedPath: false,
};

let cachedViewpoints: Record<string, Viewpoint> | null = null;

/** Called by useViewpointsQuery() once the real table has loaded. */
export function setViewpointsCache(viewpoints: Viewpoint[]): void {
  cachedViewpoints = Object.fromEntries(viewpoints.map((v) => [v.key, v]));
}

/** Test-only: clears the cache so a test can exercise the fallback path. */
export function clearViewpointsCache(): void {
  cachedViewpoints = null;
}

function activeViewpoints(): Record<string, Viewpoint> {
  return cachedViewpoints ?? fallbackViewpoints;
}

export function getViewpoint(key: string): Viewpoint {
  const viewpoint = activeViewpoints()[key];
  if (!viewpoint) {
    throw new Error(`Unknown viewpoint: ${key}`);
  }
  return viewpoint;
}

export function listViewpoints(): Viewpoint[] {
  return Object.values(activeViewpoints()).sort((a, b) => a.sortOrder - b.sortOrder);
}

/**
 * Region keys whose own Region placement treats the viewpoint's x/y as the
 * panel's *centre* — distinct from Gallery, where a flyTo/setCamera
 * (viewpoint) call landing with that same x/y as the camera's own
 * top-left is the already-tested, intentional behaviour (interpolateCamera
 * in math.ts is built to end there exactly). Contact (T6, alongside About
 * until docs/decisions.md D-71's Step 9 removed it) was the first case
 * where a visitor can land directly on a region whose real,
 * immediately-readable content — not hidden behind a modal or the film
 * layer — must actually be centred the moment they arrive, rather than
 * left mostly off-screen above/left of the viewport (found in review,
 * Greptile/CodeRabbit, PR #3).
 *
 * shop-wall/shop-floor (T2) turned out to need the same treatment, found
 * afterwards by the owner: unlike Collage's many generative, spread-out
 * photos (where landing on one quadrant of a large browsable field and
 * panning the rest is reasonable), each Shop region is seeded with exactly
 * one small, curated product card, deliberately centred on the region's
 * own viewpoint coordinate (scripts/seed-products.ts's own comment: "centred
 * on supabase/seed.sql's 'shop-floor' viewpoint"). Landing with that
 * coordinate as the camera's raw top-left instead cropped roughly half of
 * that single card (and left most of the screen empty board) on arrival —
 * the same root cause as the pre-fix About/Contact bug, just milder to
 * notice because something (the card's own bottom-right quadrant) was
 * still visible rather than nothing at all.
 *
 * "landing" joined this set once it got the same kind of real, immediately-
 * readable content (docs/decisions.md D-81, the board's centre seal) — the
 * Home button and keyboard "0" shortcut both already flew here before the
 * seal existed, raw-top-left, same as "gallery"'s own intentional semantics
 * (harmless when the spot was empty board). Confirmed by screenshot once
 * the seal was built: landing there showed only its bottom-right quarter,
 * abruptly cropped, the exact same bug shape Contact/Shop already had.
 *
 * "collage" joined this set for client feedback (docs/decisions.md D-98):
 * raising its zoom while it stayed a raw top-left corner pushed the
 * seeded photo stack's own content out of frame on mobile. Its own x/y
 * here is now purely a camera centre, decoupled from
 * COLLAGE_CONTENT_ORIGIN below, which still anchors the actual photo
 * layout (Gallery.tsx's own `<Collage>` call) exactly where it always
 * has — this exception only ever affects where the *camera* lands, never
 * where photos are positioned in world space.
 */
const CENTERED_REGION_KEYS = new Set(["landing", "contact", "shop-wall", "shop-floor", "collage"]);

/**
 * Where the collage's own photo stack actually originates in world space
 * (the stack-origin corner `stripsLayout`'s own inset/offsets build out
 * from) — Gallery.tsx's `<Collage centerX/centerY>` call uses this
 * directly, not `getViewpoint("collage").x/.y`, now that the latter is a
 * camera centre (CENTERED_REGION_KEYS above, docs/decisions.md D-98) and
 * the two have to stay independent: moving the camera's own landing spot
 * must never also move where the already-tuned, already-verified photo
 * positions themselves render. Equal to collage's own pre-D-98 x/y
 * (2000, -1200) — nothing about the actual layout changed, only what the
 * camera looks at on arrival.
 */
export const COLLAGE_CONTENT_ORIGIN = { x: 2000, y: -1200 };

/**
 * The camera to use when flying to or setting `viewpoint` directly —
 * every call site that takes a Viewpoint off this registry and hands it
 * to the camera store (Gallery.tsx's initial mount, FilmStage's Continue
 * handoff, CanvasChrome's minimap/region-tab clicks and Home button,
 * useGuidedModeStore's next/previous/setMode) should go through this
 * rather than passing the raw viewpoint straight through, so the
 * CENTERED_REGION_KEYS exception above only has to be decided in one
 * place. A no-op (returns `viewpoint` itself) for every other region.
 */
export function cameraForViewpoint(viewpoint: Viewpoint, viewport: { width: number; height: number }): Camera {
  if (!CENTERED_REGION_KEYS.has(viewpoint.key)) return viewpoint;
  return cameraFromCenter(viewpoint, viewpoint.zoom, viewport.width, viewport.height);
}

/**
 * The true world point `viewpoint`'s camera actually centres the viewport
 * on once landed, at viewport size (vw, vh) — the counterpart "nearest
 * viewpoint to the current camera" comparisons need, instead of a raw
 * `cameraCenter(viewpoint, vw, vh)` call (which assumes the viewpoint's
 * own x/y is already a landed camera position: true for every region
 * except About/Contact). Without this, `nearestViewpoint()` and
 * `nearestGuidedIndex()` — unaware of `cameraForViewpoint()`'s own
 * CENTERED_REGION_KEYS exception above — compared the real, now-correctly-
 * centred Contact camera against the *wrong* candidate centres, so the
 * page showed the wrong "you are at" region name and switching Explore
 * → Guided flew away from Contact entirely (found in review, Greptile, PR
 * #3, on this very fix).
 *
 * For a centred region this is simply the viewpoint's own x/y (that's the
 * definition `cameraForViewpoint` computes backward from via
 * `cameraFromCenter`); for every other region it's unchanged —
 * `cameraCenter(viewpoint, vw, vh)`, exactly as before this fix.
 */
export function viewpointCenter(viewpoint: Viewpoint, vw: number, vh: number): { x: number; y: number } {
  if (CENTERED_REGION_KEYS.has(viewpoint.key)) return { x: viewpoint.x, y: viewpoint.y };
  return cameraCenter(viewpoint, vw, vh);
}
