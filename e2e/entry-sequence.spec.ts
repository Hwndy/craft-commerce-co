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
  // regardless of unlock state, confirmed by this test's own earlier
  // version (click through, film must play).
  // (2) Owner-reported: that fix went too far the other way — a device
  // that had already watched the film still replayed it on *every* fresh
  // "/" load, because nothing on the landing page itself ever consulted
  // the persisted unlock flag before showing the seal at all; only a
  // direct /gallery deep link ever skipped it. Fixed by redirecting
  // straight to /gallery from "/" itself, before any click, once the gate
  // resolves already-unlocked (LandingVideo.tsx) — the same thing a
  // direct /gallery deep link already does, now also from "/". This
  // replaces the previous version of this test, which asserted the
  // opposite (click through still plays the film) — that's no longer the
  // product's intent for an already-unlocked device.
  test("an already-unlocked device skips the whole entry sequence on a fresh '/' load", async ({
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

    // Now the real scenario: a fresh visit starting from the landing
    // page, on this now-already-unlocked device — no click at all.
    await page.goto("/");
    await expect(page).toHaveURL(/\/gallery$/, { timeout: 5000 });

    // Not just skipped quickly — the film must never have been shown at
    // all. Asserting the stage's own real computed opacity directly
    // (rather than toBeVisible(), which doesn't check it) is what
    // actually proves this: FilmStage.tsx's hidden state (opacity: 0,
    // zIndex: -1, not display: none) still has a real, non-empty box.
    await expect(page.getByTestId("film-stage")).toHaveCSS("opacity", "0");
    await expect(page.getByRole("button", { name: "Enter ALL LIFE" })).not.toBeVisible();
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
