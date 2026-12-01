import { afterEach, describe, expect, it, vi } from "vitest";

import {
  exitFullscreenIfActive,
  isFullscreenActive,
  isFullscreenSupported,
  requestFullscreen,
  supportsNativeVideoFullscreen,
} from "./fullscreen";

/** A bare HTMLVideoElement plus whichever of iOS Safari's own
 * non-standard webkit* members a test needs — these aren't in the DOM
 * lib types, so tests assign them directly rather than fighting TS. */
function video(): HTMLVideoElement {
  return document.createElement("video");
}

afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(document, "fullscreenEnabled", { value: false, configurable: true });
  Object.defineProperty(document, "fullscreenElement", { value: null, configurable: true });
  Object.defineProperty(screen, "orientation", { value: undefined, configurable: true });
});

describe("isFullscreenSupported", () => {
  it("reflects document.fullscreenEnabled", () => {
    Object.defineProperty(document, "fullscreenEnabled", { value: true, configurable: true });
    expect(isFullscreenSupported()).toBe(true);

    Object.defineProperty(document, "fullscreenEnabled", { value: false, configurable: true });
    expect(isFullscreenSupported()).toBe(false);
  });
});

describe("supportsNativeVideoFullscreen", () => {
  it("is true only when the video exposes webkitEnterFullscreen", () => {
    const v = video();
    expect(supportsNativeVideoFullscreen(v)).toBe(false);

    (v as unknown as { webkitEnterFullscreen: () => void }).webkitEnterFullscreen = vi.fn();
    expect(supportsNativeVideoFullscreen(v)).toBe(true);
  });

  it("is false for null/undefined", () => {
    expect(supportsNativeVideoFullscreen(null)).toBe(false);
    expect(supportsNativeVideoFullscreen(undefined)).toBe(false);
  });
});

describe("isFullscreenActive", () => {
  it("is true when document.fullscreenElement is set", () => {
    Object.defineProperty(document, "fullscreenElement", { value: document.createElement("div"), configurable: true });
    expect(isFullscreenActive()).toBe(true);
  });

  it("is true when the given video is iOS's own native fullscreen element", () => {
    const v = video();
    (v as unknown as { webkitDisplayingFullscreen: boolean }).webkitDisplayingFullscreen = true;
    expect(isFullscreenActive(v)).toBe(true);
  });

  it("is false when neither document fullscreen nor the video's native fullscreen is active", () => {
    expect(isFullscreenActive(video())).toBe(false);
    expect(isFullscreenActive(null)).toBe(false);
  });
});

describe("requestFullscreen", () => {
  it("does nothing when the Fullscreen API is unsupported and no video is given", async () => {
    Object.defineProperty(document, "fullscreenEnabled", { value: false, configurable: true });
    const el = document.createElement("div");
    const requestFn = vi.fn();
    el.requestFullscreen = requestFn;

    await requestFullscreen(el);

    expect(requestFn).not.toHaveBeenCalled();
  });

  it("does nothing when the Fullscreen API is unsupported and the given video has no native fullscreen either", async () => {
    Object.defineProperty(document, "fullscreenEnabled", { value: false, configurable: true });
    await expect(requestFullscreen(document.createElement("div"), video())).resolves.toBeUndefined();
  });

  // The iOS fallback this task adds: real iPhone testing showed the
  // fixed/100dvh CSS layer alone doesn't read as full screen there, so
  // requestFullscreen() now falls back to the film's own
  // webkitEnterFullscreen() once the generic API is confirmed unsupported
  // (owner's explicit choice, trading away the custom FilmControls
  // overlay on iOS for a real full-screen, auto-rotating player there).
  it("falls back to the video's own webkitEnterFullscreen() when the Fullscreen API is unsupported (iOS Safari)", async () => {
    Object.defineProperty(document, "fullscreenEnabled", { value: false, configurable: true });
    const el = document.createElement("div");
    const genericRequest = vi.fn();
    el.requestFullscreen = genericRequest;
    const v = video();
    const enterFullscreen = vi.fn();
    (v as unknown as { webkitEnterFullscreen: () => void }).webkitEnterFullscreen = enterFullscreen;

    await requestFullscreen(el, v);

    expect(enterFullscreen).toHaveBeenCalledTimes(1);
    expect(genericRequest).not.toHaveBeenCalled();
  });

  it("swallows a webkitEnterFullscreen() exception the same way as a generic rejection", async () => {
    Object.defineProperty(document, "fullscreenEnabled", { value: false, configurable: true });
    const v = video();
    (v as unknown as { webkitEnterFullscreen: () => void }).webkitEnterFullscreen = vi.fn(() => {
      throw new DOMException("not allowed");
    });

    await expect(requestFullscreen(document.createElement("div"), v)).resolves.toBeUndefined();
  });

  it("never attempts orientation lock on the native-video fallback (iOS has no such API)", async () => {
    Object.defineProperty(document, "fullscreenEnabled", { value: false, configurable: true });
    const v = video();
    (v as unknown as { webkitEnterFullscreen: () => void }).webkitEnterFullscreen = vi.fn();
    const lock = vi.fn();
    Object.defineProperty(screen, "orientation", { value: { lock }, configurable: true });

    await requestFullscreen(document.createElement("div"), v);

    expect(lock).not.toHaveBeenCalled();
  });

  it("calls element.requestFullscreen() when supported", async () => {
    Object.defineProperty(document, "fullscreenEnabled", { value: true, configurable: true });
    const el = document.createElement("div");
    const requestFn = vi.fn().mockResolvedValue(undefined);
    el.requestFullscreen = requestFn;

    await requestFullscreen(el);

    expect(requestFn).toHaveBeenCalledTimes(1);
  });

  it("prefers the generic Fullscreen API over the native-video fallback when both are available", async () => {
    Object.defineProperty(document, "fullscreenEnabled", { value: true, configurable: true });
    const el = document.createElement("div");
    const genericRequest = vi.fn().mockResolvedValue(undefined);
    el.requestFullscreen = genericRequest;
    const v = video();
    const enterFullscreen = vi.fn();
    (v as unknown as { webkitEnterFullscreen: () => void }).webkitEnterFullscreen = enterFullscreen;

    await requestFullscreen(el, v);

    expect(genericRequest).toHaveBeenCalledTimes(1);
    expect(enterFullscreen).not.toHaveBeenCalled();
  });

  it("swallows a rejection (e.g. gesture too stale, user declined)", async () => {
    Object.defineProperty(document, "fullscreenEnabled", { value: true, configurable: true });
    const el = document.createElement("div");
    el.requestFullscreen = vi.fn().mockRejectedValue(new DOMException("denied"));

    await expect(requestFullscreen(el)).resolves.toBeUndefined();
  });

  // Client feedback (docs/decisions.md D-71): landscape rotation while
  // fullscreen, on browsers that support it (Android Chrome) — not called
  // at all when the fullscreen request itself failed/was declined.
  it("locks landscape orientation once fullscreen succeeds, when the API exists", async () => {
    Object.defineProperty(document, "fullscreenEnabled", { value: true, configurable: true });
    const el = document.createElement("div");
    el.requestFullscreen = vi.fn().mockResolvedValue(undefined);
    const lock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(screen, "orientation", { value: { lock }, configurable: true });

    await requestFullscreen(el);

    expect(lock).toHaveBeenCalledWith("landscape");
  });

  it("doesn't attempt to lock orientation when the fullscreen request itself failed", async () => {
    Object.defineProperty(document, "fullscreenEnabled", { value: true, configurable: true });
    const el = document.createElement("div");
    el.requestFullscreen = vi.fn().mockRejectedValue(new DOMException("denied"));
    const lock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(screen, "orientation", { value: { lock }, configurable: true });

    await requestFullscreen(el);

    expect(lock).not.toHaveBeenCalled();
  });

  it("does nothing when the orientation-lock API doesn't exist at all (iOS Safari)", async () => {
    Object.defineProperty(document, "fullscreenEnabled", { value: true, configurable: true });
    const el = document.createElement("div");
    el.requestFullscreen = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(screen, "orientation", { value: undefined, configurable: true });

    await expect(requestFullscreen(el)).resolves.toBeUndefined();
  });

  it("swallows an orientation-lock rejection the same way as a fullscreen rejection", async () => {
    Object.defineProperty(document, "fullscreenEnabled", { value: true, configurable: true });
    const el = document.createElement("div");
    el.requestFullscreen = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(screen, "orientation", {
      value: { lock: vi.fn().mockRejectedValue(new DOMException("not supported")) },
      configurable: true,
    });

    await expect(requestFullscreen(el)).resolves.toBeUndefined();
  });
});

describe("exitFullscreenIfActive", () => {
  it("does nothing when nothing is fullscreen", async () => {
    Object.defineProperty(document, "fullscreenElement", { value: null, configurable: true });
    const exitFn = vi.fn();
    document.exitFullscreen = exitFn;

    await exitFullscreenIfActive();

    expect(exitFn).not.toHaveBeenCalled();
  });

  it("calls document.exitFullscreen() when something is fullscreen", async () => {
    const el = document.createElement("div");
    Object.defineProperty(document, "fullscreenElement", { value: el, configurable: true });
    const exitFn = vi.fn().mockResolvedValue(undefined);
    document.exitFullscreen = exitFn;

    await exitFullscreenIfActive();

    expect(exitFn).toHaveBeenCalledTimes(1);
  });

  it("unlocks orientation when something is fullscreen and the API exists", async () => {
    const el = document.createElement("div");
    Object.defineProperty(document, "fullscreenElement", { value: el, configurable: true });
    document.exitFullscreen = vi.fn().mockResolvedValue(undefined);
    const unlock = vi.fn();
    Object.defineProperty(screen, "orientation", { value: { unlock }, configurable: true });

    await exitFullscreenIfActive();

    expect(unlock).toHaveBeenCalledTimes(1);
  });

  it("doesn't call unlock when nothing is fullscreen", async () => {
    Object.defineProperty(document, "fullscreenElement", { value: null, configurable: true });
    const unlock = vi.fn();
    Object.defineProperty(screen, "orientation", { value: { unlock }, configurable: true });

    await exitFullscreenIfActive();

    expect(unlock).not.toHaveBeenCalled();
  });

  // The iOS fallback this task adds, mirroring requestFullscreen()'s own.
  it("calls the video's own webkitExitFullscreen() when it's the one in native fullscreen (iOS Safari)", async () => {
    Object.defineProperty(document, "fullscreenElement", { value: null, configurable: true });
    const v = video();
    (v as unknown as { webkitDisplayingFullscreen: boolean }).webkitDisplayingFullscreen = true;
    const exitVideoFullscreen = vi.fn();
    (v as unknown as { webkitExitFullscreen: () => void }).webkitExitFullscreen = exitVideoFullscreen;

    await exitFullscreenIfActive(v);

    expect(exitVideoFullscreen).toHaveBeenCalledTimes(1);
  });

  it("doesn't call the video's webkitExitFullscreen() when it isn't displaying native fullscreen", async () => {
    const v = video();
    const exitVideoFullscreen = vi.fn();
    (v as unknown as { webkitExitFullscreen: () => void }).webkitExitFullscreen = exitVideoFullscreen;

    await exitFullscreenIfActive(v);

    expect(exitVideoFullscreen).not.toHaveBeenCalled();
  });

  it("swallows a webkitExitFullscreen() exception", async () => {
    const v = video();
    (v as unknown as { webkitDisplayingFullscreen: boolean }).webkitDisplayingFullscreen = true;
    (v as unknown as { webkitExitFullscreen: () => void }).webkitExitFullscreen = vi.fn(() => {
      throw new DOMException("refused");
    });

    await expect(exitFullscreenIfActive(v)).resolves.toBeUndefined();
  });
});
