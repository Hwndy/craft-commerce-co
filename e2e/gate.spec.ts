import { test, expect } from "@playwright/test";

/** Forces every play() attempt to reject, so the fallback chain lands on the play-button tier. */
async function forceAutoplayBlocked(page: import("@playwright/test").Page) {
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.play = () =>
      Promise.reject(new DOMException("blocked for test", "NotAllowedError"));
  });
}

test.describe("first-watch gate", () => {
  test("a direct /gallery visit with autoplay fully blocked shows the play button, not a black screen", async ({
    page,
    browserName,
  }) => {
    // See docs/decisions.md D-27: this environment's WebKit build cannot
    // decode this project's HLS film at all (no native HLS, no MSE codec
    // support) — real Safari is unaffected and must be checked by hand.
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
    await forceAutoplayBlocked(page);
    await page.goto("/gallery");

    await expect(page.getByRole("button", { name: "Play the film" })).toBeVisible({
      timeout: 10000,
    });
  });

  test("cannot be unlocked by seeking straight to the end", async ({ page, browserName }) => {
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
    await page.goto("/gallery");
    const video = page.locator("video").last();
    await expect(video).toBeVisible();
    await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.readyState)).toBeGreaterThanOrEqual(1);

    await video.evaluate((el: HTMLVideoElement) => {
      const duration = el.duration;
      el.currentTime = Math.max(0, duration - 2);
      el.dispatchEvent(new Event("timeupdate"));
      el.currentTime = duration;
      el.dispatchEvent(new Event("timeupdate"));
      el.pause();
      el.dispatchEvent(new Event("ended"));
    });

    // The cheat attempt must not produce the unlocked Replay/Continue screen.
    await expect(page.getByRole("button", { name: "Continue" })).not.toBeVisible();
    const unlocked = await page.evaluate(() =>
      Object.keys(localStorage).some(
        (k) => k.startsWith("alllife:film:") && localStorage.getItem(k) === "true"
      )
    );
    expect(unlocked).toBe(false);
  });

  test("locks, then unlocks after a genuine watch-through, offering Replay and Continue", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
    await page.goto("/gallery");
    const video = page.locator("video").last();
    await expect(video).toBeVisible();
    await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.readyState)).toBeGreaterThanOrEqual(1);

    // "Watch once to unlock the gallery" hint is present while locked
    // (docs/decisions.md D-45/D-50). Scoped to the visual pill's own
    // data-testid, not getByText: the sr-only live region added by D-50
    // for the AT announcement itself carries the identical string, so a
    // bare text locator would be ambiguous (same fix PhotoViewer's
    // filmstrip already needed this PR).
    await expect(page.getByTestId("film-lock-pill")).toBeVisible();

    // Simulate an honestly-paced watch-through via synthetic timeupdate
    // events (waiting out the real ~20s test film in real time works too,
    // but this keeps the test fast and deterministic regardless of the
    // fixture's exact duration). Relies on the video still genuinely
    // playing (video.paused === false) so each synthetic event counts as
    // real progress under the gate's own anti-cheat rule.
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

    // Generous timeout: the state is already correct the instant the evaluate()
    // above resolves — this only waits out React's render under CPU contention
    // (e.g. several browser engines running other specs in parallel).
    await expect(page.getByRole("button", { name: "Replay" })).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole("button", { name: "Continue" })).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId("film-lock-pill")).not.toBeVisible();

    const unlocked = await page.evaluate(() =>
      Object.keys(localStorage).some(
        (k) => k.startsWith("alllife:film:") && localStorage.getItem(k) === "true"
      )
    );
    expect(unlocked).toBe(true);

    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.locator('section[data-region-id="gallery"]')).toBeVisible();

    // T10: Continue hands the visitor off to the collage, not wherever
    // Explore-mode panning happened to leave the camera. "collage" is a
    // centred region now (docs/decisions.md D-98), so this depends on the
    // real viewport rather than being a fixed top-left corner.
    const viewport = page.viewportSize();
    if (!viewport) throw new Error("expected a real viewport size");
    const collageViewpoint = {
      x: 2362 - viewport.width / (2 * 1.5),
      y: -736 - viewport.height / (2 * 1.5),
    };
    await expect
      .poll(async () => {
        const camera = page.locator("[data-camera-x]").first();
        return {
          x: Number(await camera.getAttribute("data-camera-x")),
          y: Number(await camera.getAttribute("data-camera-y")),
        };
      })
      .toEqual(collageViewpoint);

    // CanvasChrome only appears once the film is out of the way (T10) —
    // showing it earlier would let a visitor navigate off before the gate
    // can ever lock them in.
    await expect(page.getByRole("button", { name: "Home" })).toBeVisible();
  });

  test("a returning visitor who already unlocked is not re-locked", async ({ page, browserName }) => {
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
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

    await page.reload();

    await expect(page.getByTestId("film-lock-pill")).not.toBeVisible();
  });

  test("a direct /gallery/photo/:id deep link requires the gate first, then opens automatically once unlocked (T10, D-07)", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "webkit", "WebKit build in this environment cannot decode HLS — see D-27");
    // docs/decisions.md D-75: grab a real seeded photo id from /list/collage,
    // not from the Board. /gallery/collage was tried first and was wrong —
    // the "/gallery/*" splat route only recognises "contact" as a viewpoint
    // key (initialViewpointKeyFromSplat, src/pages/galleryRoute.ts); every
    // other value, "collage" included, falls through to the exact same
    // fixed-zoom OVERVIEW_VIEWPOINT camera as bare "/gallery", so it didn't
    // fix anything (caught in review, confirmed still red in CI). Clicking
    // Continue (the mechanism every *other* test relies on) isn't available
    // either — it's gated on `hasEnded && isUnlocked`, i.e. only ever shown
    // after a genuine watch-through, which is the one state this test must
    // never actually reach before the deep link below (that would persist
    // isUnlocked to localStorage via recordTimeUpdate and silently turn the
    // "still locked" assertions that follow into a false pass).
    // /list/collage sidesteps all of it: a plain, unconditional list of
    // every real published photo (ListRegion.tsx), with no camera/culling
    // and no gate-store interaction of any kind.
    await page.goto("/list/collage");
    const photoId = await page.locator("[data-photo-id]").first().getAttribute("data-photo-id");
    expect(photoId).toBeTruthy();

    await page.goto(`/gallery/photo/${photoId}`);
    const video = page.locator("video").last();
    await expect(video).toBeVisible();
    await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.readyState)).toBeGreaterThanOrEqual(1);
    await expect(page.getByTestId("film-lock-pill")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // CanvasChrome mustn't be reachable either while locked.
    await expect(page.getByRole("button", { name: "Home" })).toHaveCount(0);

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

    // The deep link's destination opens on its own, with no further
    // navigation — the URL never changed, only isUnlocked did.
    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10000 });
    await expect(page.getByLabel("Close")).toBeVisible();
  });
});
