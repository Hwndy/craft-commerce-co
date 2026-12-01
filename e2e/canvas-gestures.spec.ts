import { test, expect, type Page } from "@playwright/test";

/**
 * Board gestures only matter once the Board is actually visible — on
 * /gallery that's behind FilmStage's full-screen layer until the gate
 * unlocks and Continue is clicked (src/pages/Gallery.tsx, T12). Reuses
 * the same synthetic honest-watch-through simulation as e2e/gate.spec.ts
 * rather than a throwaway dev harness, since /dev/canvas (any Vite
 * `build` command, any --mode) never actually ships import.meta.env.DEV
 * as true — only `vite dev` does — so it can't be reached by the
 * webServer (`vite preview`) this config's Playwright tests run against.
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

  // Found properly root-causing the recurring wheel/double-click/keyboard
  // failures in this file (docs/decisions.md D-66), after an earlier,
  // incomplete CPU-contention diagnosis (D-65) didn't actually fix them:
  // Continue's own onClick (FilmStage.tsx) calls flyTo() without awaiting
  // it, and this function used to return the instant the section became
  // visible — which happens as soon as hide() runs, well before the
  // flight itself settles. flyTo()'s own rAF loop overwrites `camera`
  // every frame for up to ~2.2s (math.ts's flightDurationMs); a single-
  // shot gesture (one wheel event, one dblclick, one keypress) fired
  // during that window writes its own camera update exactly once, which
  // the flight's very next frame clobbers — permanently, with nothing to
  // retry it. Multi-event gestures (drag's several mousemoves, several
  // ArrowRight presses) survived because at least one of their repeated
  // writes typically landed after the flight settled — exactly the
  // pattern of which tests in this file failed and which didn't.
  // data-camera-flying (Board.tsx) mirrors the camera store's own
  // isFlying, so this can wait for the *real* settle condition instead of
  // a fixed delay or guessing from the camera's own values.
  await expect(page.locator("[data-camera-flying]")).toHaveAttribute("data-camera-flying", "false", {
    timeout: 5000,
  });

  // Gesture tests don't need the film still decoding in the background —
  // pausing it frees up this page's main thread.
  await video.evaluate((el: HTMLVideoElement) => el.pause());
}

async function getCamera(page: Page) {
  const viewport = page.locator("[data-camera-zoom]").first();
  const [x, y, zoom] = await Promise.all([
    viewport.getAttribute("data-camera-x"),
    viewport.getAttribute("data-camera-y"),
    viewport.getAttribute("data-camera-zoom"),
  ]);
  if (x == null || y == null || zoom == null) return null;
  return { x: Number(x), y: Number(y), zoom: Number(zoom) };
}

test.describe("canvas gestures", () => {
  // No special per-test timeouts needed here (an earlier pass through this
  // file added several, up to 75000ms, chasing an incomplete CPU-contention
  // diagnosis — docs/decisions.md D-65) — the real cause (D-66) was
  // revealBoard() racing Continue's own un-awaited flyTo(), now fixed in
  // revealBoard() itself, which actually resolves these tests in
  // milliseconds again, same as every other gesture test in this file.
  test("wheel zooms the camera about the pointer", async ({ page, browserName }) => {
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
    await revealBoard(page);

    const before = await getCamera(page);
    expect(before).toBeTruthy();

    await page.mouse.move(400, 300);
    await page.mouse.wheel(0, -400);
    await expect.poll(async () => (await getCamera(page))?.zoom).toBeGreaterThan(before!.zoom);

    const zoomedIn = await getCamera(page);
    await page.mouse.wheel(0, 400);
    await expect.poll(async () => (await getCamera(page))?.zoom).toBeLessThan(zoomedIn!.zoom);
  });

  test("dragging pans the camera", async ({ page, browserName }) => {
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
    await revealBoard(page);

    const before = await getCamera(page);

    await page.mouse.move(400, 300);
    await page.mouse.down();
    await page.mouse.move(250, 300, { steps: 10 });
    await page.mouse.up();

    // Dragging the pointer left should pan the camera's world x forward
    // (content "sticks to the pointer" — see useBoardGestures.ts).
    await expect.poll(async () => (await getCamera(page))?.x).toBeGreaterThan(before!.x);
  });

  test("double-click zooms in about the click point", async ({ page, browserName }) => {
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
    await revealBoard(page);

    const before = await getCamera(page);

    // A native "dblclick" only fires if the browser's own click-coalescing
    // window isn't missed between the two synthetic clicks. Under CI's
    // shared-CPU-across-4-parallel-projects load (docs/decisions.md D-65/
    // D-66, playwright.config.ts's own comment) that window is occasionally
    // missed, landing as two separate single clicks instead — no dblclick
    // event ever reaches handleDoubleClick, so polling the same failed
    // attempt for longer never helps (CI has shown zoom stuck at exactly
    // `1` for the full 5s poll). Re-issuing the dblclick is what actually
    // gives this a second chance, same as the repeated events the passing
    // wheel/drag gestures in this file already get "for free".
    await expect(async () => {
      await page.mouse.dblclick(400, 300);
      await expect.poll(async () => (await getCamera(page))?.zoom, { timeout: 2000 }).toBeGreaterThan(before!.zoom);
    }).toPass({ timeout: 8000 });
  });

  test("keyboard: arrows pan, +/- zoom, 0 returns home", async ({ page, browserName }) => {
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
    await revealBoard(page);

    await page.locator("[data-camera-zoom]").first().focus();

    const before = await getCamera(page);
    await page.keyboard.press("ArrowRight");
    await expect.poll(async () => (await getCamera(page))?.x).toBeGreaterThan(before!.x);

    const panned = await getCamera(page);
    await page.keyboard.press("+");
    await expect.poll(async () => (await getCamera(page))?.zoom).toBeGreaterThan(panned!.zoom);

    await page.keyboard.press("0");
    // flyTo animates to the landing viewpoint, centred (docs/decisions.md
    // D-81, the board's centre seal) — not raw x=0 as the viewport's own
    // top-left corner, which would crop the seal. Poll until settled.
    const viewport = page.viewportSize();
    if (!viewport) throw new Error("expected a real viewport size");
    await expect.poll(async () => (await getCamera(page))?.x).toBeCloseTo(0 - viewport.width / 2, 0);
    await expect.poll(async () => (await getCamera(page))?.y).toBeCloseTo(0 - viewport.height / 2, 0);
    await expect.poll(async () => (await getCamera(page))?.zoom).toBeCloseTo(1, 1);
  });

  test("Tab-focusing a node flies the camera to bring it back into view", async ({ page, browserName }) => {
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
    await revealBoard(page);

    // Gallery.tsx's film-thumbnail button is a real focusable node inside
    // the Board. Pan it off-centre first, so refocusing it has somewhere
    // real to move the camera back to — docs/02-canvas-spec.md §9/FR-8.9.
    // Matched on its subtitle ("Film · Collage"), not a "Gallery"-prefixed
    // name: CanvasChrome's own guided-mode region tab is also just named
    // "Gallery", and this card no longer has a composed aria-label
    // starting with "Gallery," (removed — see Gallery.tsx's own comment,
    // found via axe's label-content-name-mismatch in CI).
    const node = page.getByRole("button", { name: /Film · Collage/ });
    await page.locator("[data-camera-zoom]").first().focus();
    for (let i = 0; i < 10; i++) await page.keyboard.press("ArrowRight");
    const panned = await getCamera(page);

    await node.focus();
    await expect.poll(async () => (await getCamera(page))?.x, { timeout: 10000 }).toBeLessThan(panned!.x);
  });

  // T11: "deep link opens at the right camera" (B4) — a plain /gallery
  // visit (no requested region), not just the photo deep link T9/T10
  // already cover. Lands on OVERVIEW_VIEWPOINT (docs/decisions.md D-71,
  // Step 6), not the "gallery" viewpoint specifically — src/pages/
  // Gallery.tsx's mount effect only falls back to a named viewpoint when
  // one was actually requested (e.g. /gallery/contact).
  test("/gallery opens at a wide overview of the whole board", async ({ page, browserName }) => {
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
    await page.goto("/gallery");
    const viewport = page.viewportSize();
    if (!viewport) throw new Error("expected a real viewport size");
    await expect.poll(() => getCamera(page)).toEqual({
      x: 0 - viewport.width / (2 * 0.18),
      y: 600 - viewport.height / (2 * 0.18),
      zoom: 0.18,
    });
  });

  test("guided mode: Explore/Guided switch keeps position, and Next/Previous cycle gallery and collage at the right camera", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
    await revealBoard(page); // Continue's own flyTo (T10) leaves the camera at collage.

    // "collage" is a centred region now (docs/decisions.md D-98) — its
    // camera depends on the real viewport, like shop-wall/contact below,
    // so it's computed here rather than hardcoded.
    const viewport = page.viewportSize();
    if (!viewport) throw new Error("expected a real viewport size");
    const collageCamera = {
      x: 2362 - viewport.width / (2 * 1.5),
      y: -736 - viewport.height / (2 * 1.5),
      zoom: 1.5,
    };
    // T10 wired CanvasChrome into Gallery.tsx for the first time — this is
    // its first real-page exercise of Guided mode, not just CanvasChrome's
    // own isolated component tests. Landing (the only other guided-path
    // viewpoint, docs/02-canvas-spec.md §6) isn't a Board page at all, so
    // cycling past gallery into it has nothing meaningful to assert here —
    // out of scope until a later phase gives it somewhere real to go.
    const modeButton = page.getByRole("button", { name: /^(Guided|Explore)$/ });
    await expect(modeButton).toHaveText("Guided");

    // currentIndex starts at 0 on every fresh page load regardless of
    // where Continue's own flyTo left the camera, so it doesn't yet agree
    // with "collage" — B3's "switch without losing position" is exactly
    // the mechanism that resolves this: switching Explore -> Guided flies
    // to the nearest path viewpoint to wherever the camera actually is
    // (useGuidedModeStore.ts), which is collage here.
    await modeButton.click(); // Guided -> Explore: keeps the camera at collage.
    await expect.poll(() => getCamera(page)).toEqual(collageCamera);
    await modeButton.click(); // Explore -> Guided: resyncs currentIndex to collage.
    await expect.poll(() => getCamera(page)).toEqual(collageCamera);

    await page.getByRole("button", { name: "Previous" }).click();
    await expect.poll(() => getCamera(page)).toEqual({ x: -2000, y: -1200, zoom: 1 });
    await expect(page.locator('section[data-region-id="gallery"]')).toBeVisible();

    // "Next: Collage" — names the real target (docs/decisions.md D-45), not a bare "Next".
    await page.getByRole("button", { name: "Next: Collage" }).click();
    await expect.poll(() => getCamera(page)).toEqual(collageCamera);
    await expect(page.locator("[data-photo-id]").first()).toBeVisible();

    // T2 (found by the owner, docs/decisions.md D-60): Shop's two regions
    // are centred the same way About/Contact are, unlike Gallery/Collage
    // above — each is seeded with exactly one small product card deliberately
    // centred on its own viewpoint coordinate (scripts/seed-products.ts),
    // so landing with that coordinate as the camera's raw top-left cropped
    // roughly half the card instead. Computed from the real viewport, not
    // hardcoded, since the centred camera depends on it. Asserts the real
    // seeded product card's own bounding box, not just the region section
    // being present — found in review (CodeRabbit, PR #4): the CI workflow
    // only ever seeded a floor product, so the wall assertion previously
    // only ever exercised the region's empty-rect fallback, never a real
    // card that could actually be cropped (now seeded in ci.yml too).
    // (viewport was already computed above, for collageCamera.)

    async function expectFullyInViewport(locator: ReturnType<Page["getByRole"]>) {
      const box = await locator.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(viewport!.width);
      expect(box!.y + box!.height).toBeLessThanOrEqual(viewport!.height);
    }

    // Client feedback, 18 Nov 2026 (docs/decisions.md D-78): "merge
    // wall+floor into one shop space" — "Shop (wall)"/"Shop (floor)" used
    // to be two distinct named viewpoints flying to the exact same camera
    // position (D-71's "sixth correction"); migration 0009 dropped
    // "shop-floor" from the guided path and relabelled "shop-wall" to
    // "The Shop", since there's only one stop left to arrive at. Both
    // CI-seeded products (one "wall"-zone, one "floor"-zone) render
    // together in the one merged floor grid now (ShopRoomScene.tsx), so
    // both are on screen from this single click — no second step needed.
    await page.getByRole("button", { name: "Next: The Shop" }).click();
    await expect
      .poll(() => getCamera(page))
      .toEqual({ x: 2000 - viewport.width / 2, y: 1200 - viewport.height / 2, zoom: 1 });
    await expectFullyInViewport(page.getByRole("button", { name: /Sample Belt No\.2/ }));
    await expectFullyInViewport(page.getByRole("button", { name: /Sample Belt No\.5/ }));

    // Found in review (CodeRabbit, PR #30): the assertions above would
    // still pass even if "shop-floor" had stayed in the guided path (both
    // belts are visible the moment "The Shop" is reached regardless) — so
    // on their own they don't actually prove the extra stop is gone. This
    // does: the very next guided-path target is "Contact" directly, with
    // nothing in between.
    await expect(page.getByRole("button", { name: "Next: Contact" })).toBeVisible();
  });
});
