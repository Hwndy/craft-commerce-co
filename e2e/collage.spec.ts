import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "@playwright/test";

/**
 * Same genuine-watch-through reveal used by e2e/canvas-gestures.spec.ts —
 * the collage only matters once the Board is visible behind FilmStage's
 * full-screen layer (src/pages/Gallery.tsx).
 */
async function revealBoard(page: Page) {
  await page.goto("/gallery");
  const video = page.locator("video").last();
  await expect(video).toBeVisible();
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.readyState)).toBeGreaterThanOrEqual(1);

  await video.evaluate((el: HTMLVideoElement) => {
    const duration = el.duration;
    el.currentTime = 0;
    el.dispatchEvent(new Event("timeupdate"));
    for (let t = 0.5; t <= duration; t += 0.5) {
      el.currentTime = t;
      el.dispatchEvent(new Event("timeupdate"));
    }
    el.currentTime = duration;
    el.pause();
    el.dispatchEvent(new Event("ended"));
  });

  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator('section[data-region-id="gallery"]')).toBeVisible();
  await video.evaluate((el: HTMLVideoElement) => el.pause());
}

/**
 * Flies the camera (via the keyboard — no CanvasChrome/minimap wiring
 * exists yet, deferred to T10, and no internal store is exposed to tests)
 * so the collage's photo cluster — centred on COLLAGE_CONTENT_ORIGIN,
 * src/canvas/viewpoints.ts, still (2000, -1200) and untouched by D-98's
 * camera-centring change below — is centred and the whole cluster fits
 * on screen, regardless of the project/device's real viewport size.
 *
 * Zooms out to the camera's floor (DEFAULT_ZOOM_LIMITS.min, 0.15 — "-"
 * enough times to clamp there from any starting zoom) first, so the
 * collage's ~1100-world-unit spread (phyllotaxis, 8 placeholder photos —
 * see docs/decisions.md on DEFAULT_RADIUS_STEP) is a small fraction of
 * even the narrowest mobile viewport's visible world area. Then reads the
 * real camera/zoom and viewport size off the DOM (data-camera-*, same
 * attributes every other gesture spec reads) and computes the *exact*
 * number of pan presses needed to centre (2000, -1200) — not a guessed
 * count — since useBoardKeyboard.ts's pan step is a fixed 80 screen-px
 * divided by the *current* zoom, which only this script's own zoom-out
 * step has just changed.
 *
 * Note this target is deliberately NOT the collage *viewpoint*'s own
 * camera-landing coordinate (2362, -736 since D-98, docs/decisions.md) —
 * this function pans independently of that, via raw keyboard presses, to
 * reach the content cluster itself regardless of where a flyTo would land.
 */
async function panToCollage(page: Page) {
  const viewport = page.viewportSize();
  const vw = viewport?.width ?? 1280;
  const vh = viewport?.height ?? 720;

  const cameraLocator = page.locator("[data-camera-zoom]").first();
  await cameraLocator.focus();
  for (let i = 0; i < 12; i++) await page.keyboard.press("-");

  const camera = {
    x: Number(await cameraLocator.getAttribute("data-camera-x")),
    y: Number(await cameraLocator.getAttribute("data-camera-y")),
    zoom: Number(await cameraLocator.getAttribute("data-camera-zoom")),
  };
  const panStepWorld = 80 / camera.zoom;
  const stepsX = Math.round((2000 - vw / (2 * camera.zoom) - camera.x) / panStepWorld);
  const stepsY = Math.round((-1200 - vh / (2 * camera.zoom) - camera.y) / panStepWorld);

  for (let i = 0; i < Math.abs(stepsX); i++) await page.keyboard.press(stepsX > 0 ? "ArrowRight" : "ArrowLeft");
  for (let i = 0; i < Math.abs(stepsY); i++) await page.keyboard.press(stepsY > 0 ? "ArrowDown" : "ArrowUp");
}

function seriousOrCritical(violations: { impact?: string | null }[]) {
  return violations.filter((v) => v.impact === "serious" || v.impact === "critical");
}

test.describe("collage region", () => {
  test("seeded photos render as focusable, labelled nodes once panned into view", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
    await revealBoard(page);
    await panToCollage(page);

    const photoButton = page.getByRole("button", { name: /^Placeholder photo \d+/ }).first();
    await expect(photoButton).toBeVisible();

    // Focusable and in reading order (docs/02-canvas-spec.md §9) — Tab
    // from the viewport should be able to reach it.
    await photoButton.focus();
    await expect(photoButton).toBeFocused();
  });

  test("has no serious or critical accessibility violations once photos are visible", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
    await revealBoard(page);
    await panToCollage(page);
    await expect(page.getByRole("button", { name: /^Placeholder photo \d+/ }).first()).toBeVisible();

    const results = await new AxeBuilder({ page }).analyze();
    expect(seriousOrCritical(results.violations), JSON.stringify(results.violations, null, 2)).toEqual([]);
  });

  test("/list/collage lists the real published photos", async ({ page }) => {
    await page.goto("/list/collage");
    await expect(page.getByText(/^Placeholder photo \d+/).first()).toBeVisible();
    await expect(page.getByText("region-label")).toHaveCount(0);
  });

  // D-45: CollageChrome only shows once the camera is actually near the
  // collage viewpoint (it shares the board with the Gallery/film region,
  // which must NOT show collage-only chrome like its Recentre button).
  // Continue's own flyTo (T10) already lands on collage, so this checks
  // that chrome disappears when guided Previous moves away to gallery,
  // then reappears on Next back to collage. (The Circle/Diagonal-strips
  // toggle this used to check was removed per the client's own feedback,
  // D-71 — the collage is diagonal strips only now, nothing to toggle.)
  // Zoom in/out is page-wide now and lives in CanvasChrome (D-102), so it
  // must show on BOTH sides of this check; Recentre is the collage-only
  // control left.
  test("collage-only chrome (Recentre) only shows while the camera is near the collage; page-wide zoom shows on both", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
    await revealBoard(page);
    await expect(page.getByRole("button", { name: "Recentre" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Zoom in" })).toBeVisible();

    // currentIndex starts at 0 (landing) on every fresh load regardless of
    // where Continue's own flyTo (T10) actually left the camera (collage) —
    // same quirk canvas-gestures.spec.ts's own guided-mode test documents.
    // Toggling Guided -> Explore -> Guided resyncs currentIndex to the
    // camera's real position before Previous/Next labels can be trusted.
    const modeButton = page.getByRole("button", { name: /^(Guided|Explore)$/ });
    await modeButton.click();
    await modeButton.click();

    await page.getByRole("button", { name: "Previous" }).click();
    await expect(page.locator('section[data-region-id="gallery"]')).toBeVisible();
    await expect(page.getByRole("button", { name: "Recentre" })).not.toBeVisible();
    await expect(page.getByRole("button", { name: "Zoom in" })).toBeVisible();

    await page.getByRole("button", { name: "Next: Collage" }).click();
    await expect(page.getByRole("button", { name: "Recentre" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Zoom in" })).toHaveCount(1);

    const photoButton = page.getByRole("button", { name: /^Placeholder photo \d+/ }).first();
    await expect(photoButton).toBeVisible();
  });
});
