import { test, expect } from "@playwright/test";

test.describe("entry sequence", () => {
  test("clicking through lands on /gallery with the film already playing", async ({
    page,
    browserName,
  }) => {
    // Playwright's Linux WebKit build has no usable H.264/AAC decoder (no
    // native HLS, no MSE codec support) — see docs/decisions.md D-27. Real
    // Safari is unaffected; verify there by hand.
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
    await page.goto("/");
    await page.getByRole("button", { name: "Enter ALL LIFE" }).click();

    // The real transition clip runs ~7.77s end to end; give it generous
    // headroom in CI.
    await expect(page).toHaveURL(/\/gallery$/, { timeout: 15000 });

    const video = page.locator("video").last();
    await expect(video).toBeVisible();
    await expect
      .poll(async () => video.evaluate((el: HTMLVideoElement) => el.paused))
      .toBe(false);
  });

  // History of this exact scenario (a device that has already watched the
  // film through once before, isUnlocked persisted in localStorage):
  // (1) Found as a real, reproduced bug: Gallery.tsx's own mount-time
  // revealAutomatically() call used to overwrite the explicit reveal()
  // LandingVideo's handleDone had just made moments earlier, dropping an
  // already-unlocked visitor onto the board mid-click-through instead of
  // the film they'd just clicked through the whole entry sequence to
  // watch. Fixed by making the click-through path always play the film
  // regardless of unlock state.
  // (2) Owner-reported: that fix went too far the other way — a device
  // that had already watched the film still replayed it on *every* fresh
  // "/" load. Fixed (D-97) by redirecting straight to /gallery from "/"
  // itself, automatically, before any click, once the gate resolves
  // already-unlocked.
  // (3) Client feedback reversed (2)'s *automatic* part, but not the
  // underlying skip: the landing seal must still show on a fresh "/" load
  // even for a returning visitor — only clicking through should skip
  // rewatching the whole film, landing on a Replay/Continue choice instead
  // of the board directly. This replaces the previous version of this
  // test, which asserted an automatic redirect with no click at all.
  test("an already-unlocked device still sees the seal on '/', but clicking through skips straight to Replay/Continue", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");

    // Unlock the gate first, the same honest-watch-through way gate.spec.ts
    // does, so this test doesn't just assert against a hand-written
    // localStorage value that happens to match the gate's own format.
    await page.goto("/gallery");
    const galleryVideo = page.locator("video").last();
    await expect(galleryVideo).toBeVisible();
    await expect
      .poll(() => galleryVideo.evaluate((el: HTMLVideoElement) => el.readyState))
      .toBeGreaterThanOrEqual(1);
    await galleryVideo.evaluate((el: HTMLVideoElement) => {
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
    await expect
      .poll(() =>
        page.evaluate(() =>
          Object.keys(localStorage).some(
            (k) => k.startsWith("alllife:film:") && localStorage.getItem(k) === "true"
          )
        )
      )
      .toBe(true);

    // A fresh visit starting from the landing page, on this now-already-
    // unlocked device, must still show the seal — no automatic redirect.
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Enter ALL LIFE" })).toBeVisible();

    // Wait for the persisted unlock to be restored before clicking. The gate
    // store starts locked and FilmStage only restores it once the film query
    // resolves; the hidden film video having metadata means that query has
    // resolved. A click before then takes D-101's early-click fallback (the
    // full ~7.8s entry sequence), which this test is not about (found in
    // review, CodeRabbit, PR #49).
    await expect
      .poll(() =>
        page.locator('[data-testid="film-stage"] video').evaluate((el: HTMLVideoElement) => el.readyState)
      )
      .toBeGreaterThanOrEqual(1);

    // Clicking through skips rewatching the film: straight to /gallery,
    // landing on the Replay/Continue choice rather than the board itself.
    await page.getByRole("button", { name: "Enter ALL LIFE" }).click();
    await expect(page).toHaveURL(/\/gallery$/, { timeout: 5000 });
    await expect(page.getByRole("button", { name: "Replay" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue" })).toBeVisible();

    // The film itself must never have started playing for this reveal.
    const video = page.locator("video").last();
    await expect(video).toBeVisible();
    await expect(video.evaluate((el: HTMLVideoElement) => el.paused)).resolves.toBe(true);
  });

  test("Skip jumps straight to /gallery without waiting out the full sequence", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Enter ALL LIFE" }).click();
    await page.waitForTimeout(500);

    const start = Date.now();
    await page.getByRole("button", { name: "Skip entry animation" }).click();
    await expect(page).toHaveURL(/\/gallery$/, { timeout: 3000 });

    expect(Date.now() - start).toBeLessThan(2000);
  });

  test("reduced motion collapses the sequence to a short cross-fade with no rays canvas", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await page.getByRole("button", { name: "Enter ALL LIFE" }).click();

    // computeReducedMotionState's total duration is 400ms — should land on
    // /gallery well under the real transition clip's ~7.77s.
    await expect(page).toHaveURL(/\/gallery$/, { timeout: 3000 });

    // RaysCanvas doesn't exist any more at all (the real transition video
    // replaced it, see src/pages/LandingVideo.tsx) — this just re-confirms
    // reduced motion never draws to a canvas.
    const raysCanvasCount = await page.locator("canvas").count();
    expect(raysCanvasCount).toBe(0);
  });
});
