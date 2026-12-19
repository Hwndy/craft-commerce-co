import { beforeEach, describe, expect, it, vi } from "vitest";

import { useFilmControllerStore } from "./filmControllerStore";

function createMockVideo(overrides: Partial<HTMLVideoElement> = {}): HTMLVideoElement {
  const video = document.createElement("video");
  Object.assign(video, overrides);
  return video;
}

beforeEach(() => {
  useFilmControllerStore.setState({
    videoElement: null,
    isPrimed: false,
    isRevealed: false,
    isAutomaticReveal: false,
    startAtChoice: false,
    fallback: "autoplay",
  });
});

describe("prime", () => {
  it("calls play() then pause() synchronously (no await) on the registered element, marking it primed", () => {
    const play = vi.fn().mockResolvedValue(undefined);
    const pause = vi.fn();
    const video = createMockVideo({ play, pause });
    useFilmControllerStore.getState().registerVideoElement(video);

    useFilmControllerStore.getState().prime();

    // pause() must happen in the same synchronous tick as play() — not
    // chained onto the play() promise — or it can race with and clobber a
    // start() call that lands shortly after (reduced-motion collapses that
    // gap to ~400ms). See the comment in filmControllerStore.ts.
    expect(play).toHaveBeenCalledTimes(1);
    expect(pause).toHaveBeenCalledTimes(1);
    expect(useFilmControllerStore.getState().isPrimed).toBe(true);
  });

  it("does not let a later start() call race with its own pause()", async () => {
    const callOrder: string[] = [];
    const play = vi.fn().mockImplementation(() => {
      callOrder.push("play");
      return Promise.resolve().then(() => callOrder.push("play-resolved"));
    });
    const pause = vi.fn().mockImplementation(() => callOrder.push("pause"));
    const video = createMockVideo({ play, pause });
    useFilmControllerStore.getState().registerVideoElement(video);

    useFilmControllerStore.getState().prime();
    await useFilmControllerStore.getState().start();

    // pause (from prime) must come immediately after the first play call,
    // never after the second (start's) play call resolves.
    const pauseIndex = callOrder.indexOf("pause");
    const secondPlayIndex = callOrder.indexOf("play", callOrder.indexOf("play") + 1);
    expect(pauseIndex).toBeGreaterThanOrEqual(0);
    expect(pauseIndex).toBeLessThan(secondPlayIndex);
  });

  it("is a no-op if there is no registered element", () => {
    expect(() => useFilmControllerStore.getState().prime()).not.toThrow();
    expect(useFilmControllerStore.getState().isPrimed).toBe(false);
  });

  it("does not prime twice", () => {
    const play = vi.fn().mockResolvedValue(undefined);
    const video = createMockVideo({ play, pause: vi.fn() });
    useFilmControllerStore.getState().registerVideoElement(video);

    useFilmControllerStore.getState().prime();
    useFilmControllerStore.getState().prime();
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("does not throw when even the priming play() attempt rejects", async () => {
    const play = vi.fn().mockRejectedValue(new DOMException("blocked", "NotAllowedError"));
    const video = createMockVideo({ play, pause: vi.fn() });
    useFilmControllerStore.getState().registerVideoElement(video);

    expect(() => useFilmControllerStore.getState().prime()).not.toThrow();
    expect(useFilmControllerStore.getState().isPrimed).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
  });
});

describe("start", () => {
  it("plays unmuted when the browser allows it (the common case after priming)", async () => {
    const play = vi.fn().mockResolvedValue(undefined);
    const video = createMockVideo({ play, muted: true });
    useFilmControllerStore.getState().registerVideoElement(video);

    await useFilmControllerStore.getState().start();

    expect(video.muted).toBe(false);
    expect(useFilmControllerStore.getState().fallback).toBe("autoplay");
  });

  it("falls back to muted when unmuted play() is rejected", async () => {
    const play = vi
      .fn()
      .mockRejectedValueOnce(new DOMException("blocked", "NotAllowedError"))
      .mockResolvedValueOnce(undefined);
    const video = createMockVideo({ play });
    useFilmControllerStore.getState().registerVideoElement(video);

    await useFilmControllerStore.getState().start();

    expect(play).toHaveBeenCalledTimes(2);
    expect(video.muted).toBe(true);
    expect(useFilmControllerStore.getState().fallback).toBe("muted");
  });

  it("falls back to a play button when even muted play() is rejected", async () => {
    const play = vi.fn().mockRejectedValue(new DOMException("blocked", "NotAllowedError"));
    const video = createMockVideo({ play });
    useFilmControllerStore.getState().registerVideoElement(video);

    await useFilmControllerStore.getState().start();

    expect(play).toHaveBeenCalledTimes(2);
    expect(useFilmControllerStore.getState().fallback).toBe("play-button");
  });

  it("never results in a black screen: fallback is always one of the three defined states", async () => {
    const play = vi.fn().mockRejectedValue(new Error("blocked"));
    const video = createMockVideo({ play });
    useFilmControllerStore.getState().registerVideoElement(video);

    await useFilmControllerStore.getState().start();

    expect(["autoplay", "muted", "play-button"]).toContain(
      useFilmControllerStore.getState().fallback
    );
  });

  it("is a no-op if there is no registered element", async () => {
    await expect(useFilmControllerStore.getState().start()).resolves.toBeUndefined();
  });
});

describe("cancelStart", () => {
  // Found in review (CodeRabbit, PR #49): FilmStage pauses the video for
  // the Replay/Continue choice, which rejects a still-pending play() with
  // AbortError. That is not an autoplay refusal, so it must not fall
  // through to the muted retry and start the film again.
  it("stops a pending start() from retrying muted once it is cancelled", async () => {
    let rejectFirst: (reason: unknown) => void = () => {};
    const play = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((_, reject) => {
            rejectFirst = reject;
          })
      )
      .mockResolvedValue(undefined);
    const video = createMockVideo({ play });
    useFilmControllerStore.getState().registerVideoElement(video);

    const pending = useFilmControllerStore.getState().start();
    useFilmControllerStore.getState().cancelStart();
    rejectFirst(new DOMException("The play() request was interrupted by a call to pause().", "AbortError"));
    await pending;

    expect(play).toHaveBeenCalledTimes(1);
    expect(useFilmControllerStore.getState().fallback).toBe("autoplay");
  });

  it("leaves a later, uncancelled start() free to use the muted fallback", async () => {
    const play = vi
      .fn()
      .mockRejectedValueOnce(new DOMException("blocked", "NotAllowedError"))
      .mockResolvedValue(undefined);
    const video = createMockVideo({ play });
    useFilmControllerStore.getState().registerVideoElement(video);

    useFilmControllerStore.getState().cancelStart();
    await useFilmControllerStore.getState().start();

    expect(play).toHaveBeenCalledTimes(2);
    expect(useFilmControllerStore.getState().fallback).toBe("muted");
  });
});

describe("reveal / hide / reset", () => {
  it("toggles isRevealed", () => {
    useFilmControllerStore.getState().reveal();
    expect(useFilmControllerStore.getState().isRevealed).toBe(true);
    useFilmControllerStore.getState().hide();
    expect(useFilmControllerStore.getState().isRevealed).toBe(false);
  });

  // T6: FilmStage's auto-hide-when-already-unlocked logic only applies to
  // Gallery.tsx's own unconditional mount-time reveal, never a visitor's
  // explicit "watch the film" click — these two actions must stay
  // distinguishable (found in review, Greptile, PR #3).
  it("reveal() is explicit: isAutomaticReveal stays false", () => {
    useFilmControllerStore.getState().reveal();
    expect(useFilmControllerStore.getState()).toMatchObject({ isRevealed: true, isAutomaticReveal: false });
  });

  it("revealAutomatically() is automatic: isAutomaticReveal is true", () => {
    useFilmControllerStore.getState().revealAutomatically();
    expect(useFilmControllerStore.getState()).toMatchObject({ isRevealed: true, isAutomaticReveal: true });
  });

  it("hide() clears isAutomaticReveal along with isRevealed", () => {
    useFilmControllerStore.getState().revealAutomatically();
    useFilmControllerStore.getState().hide();
    expect(useFilmControllerStore.getState()).toMatchObject({ isRevealed: false, isAutomaticReveal: false });
  });

  // A returning visitor's click-through from the landing seal: explicit
  // (never auto-dismissed) and flagged for FilmStage to skip straight to
  // the Replay/Continue screen instead of starting playback.
  it("revealAtChoice() is explicit and sets startAtChoice", () => {
    useFilmControllerStore.getState().revealAtChoice();
    expect(useFilmControllerStore.getState()).toMatchObject({
      isRevealed: true,
      isAutomaticReveal: false,
      startAtChoice: true,
    });
  });

  it("resets priming state without touching the registered element or isRevealed", () => {
    const video = createMockVideo();
    useFilmControllerStore.getState().registerVideoElement(video);
    useFilmControllerStore.getState().reveal();
    useFilmControllerStore.setState({ isPrimed: true, fallback: "muted" });

    useFilmControllerStore.getState().reset();

    expect(useFilmControllerStore.getState().isPrimed).toBe(false);
    expect(useFilmControllerStore.getState().fallback).toBe("autoplay");
    expect(useFilmControllerStore.getState().isRevealed).toBe(true);
    expect(useFilmControllerStore.getState().videoElement).toBe(video);
  });
});
