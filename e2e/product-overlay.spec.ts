import { test, expect, type Page } from "@playwright/test";

/** Same genuine-watch-through reveal used by e2e/canvas-gestures.spec.ts and e2e/photo-viewer.spec.ts. */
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

  // "collage" is a centred region now (docs/decisions.md D-98) — its
  // camera depends on the real viewport, so it's computed here rather
  // than hardcoded (see e2e/photo-viewer.spec.ts's own revealBoard).
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("expected a real viewport size");
  const camera = page.locator("[data-camera-x]").first();
  await expect
    .poll(async () => ({
      x: Number(await camera.getAttribute("data-camera-x")),
      y: Number(await camera.getAttribute("data-camera-y")),
      zoom: Number(await camera.getAttribute("data-camera-zoom")),
    }))
    .toEqual({
      x: 2362 - viewport.width / (2 * 1.5),
      y: -736 - viewport.height / (2 * 1.5),
      zoom: 1.5,
    });
}

test.describe("product overlay (T3)", () => {
  test("opening the seeded product from its board node shows the overlay with real content", async ({
    page,
    browserName,
    isMobile,
  }) => {
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
    // CanvasChrome's region-tab row is desktop-only (hidden md:flex) — this
    // one test's navigation step needs it; the deep-link tests below cover
    // the overlay itself on every project, mobile included.
    test.skip(isMobile, "region tabs used to reach the Shop node are desktop-only");

    await revealBoard(page);
    // docs/decisions.md D-78: "Shop (floor)" is no longer its own
    // guided-path/region-tab stop (merged into "The Shop" — migration
    // 0009); both CI-seeded products render in the one merged room now.
    await page.getByRole("button", { name: "The Shop" }).click();

    const productButton = page.getByRole("button", { name: /Sample Belt No\.5/ });
    await expect(productButton).toBeVisible({ timeout: 10000 });
    await productButton.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Sample Belt No.5")).toBeVisible();
    await expect(dialog.getByText("£40.00")).toBeVisible();
    await expect(dialog.getByText("Belt made from repurposed bike tyre")).toBeVisible();
    expect(page.url()).toContain("/gallery/shop/sample-belt-no-5");
  });

  test("a direct /gallery/shop/:slug deep link opens the overlay once unlocked", async ({ page, browserName }) => {
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
    await revealBoard(page);

    await page.goto("/gallery/shop/sample-belt-no-5");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Sample Belt No.5")).toBeVisible();
  });

  test("a bare /shop/:slug visit redirects into the same overlay (docs/01-architecture.md's documented URL)", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
    await revealBoard(page);

    await page.goto("/shop/sample-belt-no-5");
    await expect(page).toHaveURL(/\/gallery\/shop\/sample-belt-no-5$/);
    await expect(page.getByRole("dialog")).toBeVisible();
  });

  test("the X button closes the overlay and the back button closes it too", async ({ page, browserName }) => {
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
    await revealBoard(page);

    await page.goto("/gallery/shop/sample-belt-no-5");
    await expect(page.getByRole("dialog")).toBeVisible();

    await page.getByLabel("Close").click();
    await expect(page.getByRole("dialog")).not.toBeVisible();
    await expect(page).toHaveURL(/\/gallery\/?$/);

    // Re-open, then close via the browser's own Back button this time —
    // T3's own "deep link and back-button behaviour" requirement.
    await page.goto("/gallery/shop/sample-belt-no-5");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("dialog")).not.toBeVisible();
  });

  test("Escape closes the overlay", async ({ page, browserName }) => {
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
    await revealBoard(page);

    await page.goto("/gallery/shop/sample-belt-no-5");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).not.toBeVisible();
  });

  test("a deep link for an unknown slug shows a not-available message instead of crashing", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
    await revealBoard(page);

    await page.goto("/gallery/shop/not-a-real-product");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("This item isn't available")).toBeVisible();
  });

  // T4 (FR-5.1): purchase by email.
  test("the Buy / Enquire link has the right mailto subject and body, and the copy/form actions are present", async ({
    page,
    browserName,
    context,
  }) => {
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await revealBoard(page);

    await page.goto("/gallery/shop/sample-belt-no-5");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    const buyLink = dialog.getByRole("link", { name: "Buy / Enquire" });
    const href = await buyLink.getAttribute("href");
    expect(href).toBeTruthy();
    const decoded = decodeURIComponent(href!);
    expect(decoded).toContain("subject=Enquiry: Sample Belt No.5 (GBP 40)");
    expect(decoded).toContain("Sample Belt No.5");
    expect(decoded).toContain("£40.00");
    expect(decoded).toContain("/shop/sample-belt-no-5");

    await dialog.getByRole("button", { name: "Copy email address" }).click();
    const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboardText).toBe(href!.replace(/^mailto:/, "").split("?")[0]);

    // docs/decisions.md D-71, client feedback Step 8: removed for an
    // in-stock product — mailto is the only path now.
    await expect(dialog.getByRole("button", { name: "Use the form instead" })).not.toBeVisible();
  });

  // The real end-to-end "fill the form, solve Turnstile for real, hit
  // submit-enquiry" flow this file used to exercise here (and
  // e2e/contact.spec.ts exercised via Contact) no longer has a live
  // UI path for any product this CI fixture seeds — Step 8 removed the
  // in-stock "Use the form instead" button and Contact's own form outright,
  // and the only remaining EnquiryForm usage (a sold product's "Ask about
  // something similar") has no sold product in this fixture to exercise it
  // against. Unit coverage still exists (EnquiryForm.test.tsx; ProductOverlay.
  // test.tsx's sold-product test, with EnquiryForm mocked) — flagged here
  // rather than silently dropped, since AGENTS.md's Definition of Done
  // expects e2e coverage to track what's actually reachable in the UI.
});
