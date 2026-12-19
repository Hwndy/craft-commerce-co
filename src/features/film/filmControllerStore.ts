import { create } from "zustand";

import { env } from "@/lib/env";

export type AutoplayFallback = "autoplay" | "muted" | "play-button";

interface FilmControllerState {
  videoElement: HTMLVideoElement | null;
  isPrimed: boolean;
  /** Whether the full-screen film layer is the thing on screen right now. */
  isRevealed: boolean;
  /**
   * True only for a reveal Gallery.tsx triggers itself, unconditionally,
   * on every mount (T10/D-07) — false for a visitor's own explicit
   * "watch the film" click (the Gallery board card, Replay). FilmStage
   * (T6) uses this to decide whether an already-unlocked reveal should
   * dismiss itself automatically: that's correct for the former (nothing
   * to watch, don't block the board underneath) and wrong for the latter
   * (an explicit rewatch request must never be silently cancelled — found
   * in review, Greptile, PR #3, on the first attempt at this fix, which
   * couldn't tell the two apart).
   */
  isAutomaticReveal: boolean;
  /**
   * True only for the one reveal that follows a returning (already-unlocked)
   * visitor clicking through the landing seal (D-101). FilmStage (T6) checks
   * this once, on that reveal, to jump straight to the Replay/Continue
   * screen instead of starting playback — then clears it immediately, so it
   * never affects a later reveal (nav logo, Gallery's "watch again" card).
   */
  startAtChoice: boolean;
  fallback: AutoplayFallback;

  registerVideoElement: (el: HTMLVideoElement | null) => void;

  /**
   * Call from inside the "Click to enter" handler, synchronously within the
   * user gesture: play() then pause() the single shared <video> element so
   * it's unlocked for a later programmatic play() once the entry sequence
   * reveals it (docs/landing-audit.md / Phase 1 T8).
   */
  prime: () => void;

  /**
   * Call once the entry sequence reveals the Gallery (or on a direct
   * /gallery visit). Tries unmuted autoplay first (relying on prime()'s
   * gesture credit), then muted with a "tap for sound" pill, then gives up
   * and shows a play button. Respects VITE_FILM_AUTOSTART.
   */
  start: () => Promise<void>;

  /**
   * Abandons any start() still waiting on play(), so its catch can't fall
   * through to the muted retry. Call before pausing the video for a reason
   * of our own (FilmStage's Replay/Continue choice): that pause rejects the
   * pending play() with AbortError, which is not an autoplay refusal.
   */
  cancelStart: () => void;

  /** An explicit, visitor-requested reveal — never auto-dismissed. */
  reveal: () => void;
  /** Gallery.tsx's own unconditional mount-time reveal — see isAutomaticReveal. */
  revealAutomatically: () => void;
  /** A returning visitor's click-through from the landing seal — see startAtChoice. */
  revealAtChoice: () => void;
  hide: () => void;
  reset: () => void;
}

// Module-level, not store state: it only orders start() attempts and
// never needs to trigger a render.
let startTicket = 0;

export const useFilmControllerStore = create<FilmControllerState>((set, get) => ({
  videoElement: null,
  isPrimed: false,
  isRevealed: false,
  isAutomaticReveal: false,
  startAtChoice: false,
  fallback: "autoplay",

  registerVideoElement: (el) => set({ videoElement: el }),

  prime: () => {
    const { videoElement, isPrimed } = get();
    if (!videoElement || isPrimed) return;
    videoElement.playsInline = true;
    set({ isPrimed: true });
    const attempt = videoElement.play();
    // pause() runs synchronously, in the same tick as play() — not chained
    // onto the play() promise. Reduced-motion collapses the gap between
    // prime() and start() to ~400ms (vs ~7s for the full entry sequence);
    // if pause() instead waited for the promise to resolve, it could race
    // with and clobber a start() call that landed in between, silently
    // pausing a video that had already begun playing for real.
    videoElement.pause();
    if (attempt && typeof attempt.catch === "function") {
      attempt.catch(() => {
        // Even the priming attempt was blocked; start() still runs its own
        // muted / play-button fallback chain regardless.
      });
    }
  },

  start: async () => {
    const { videoElement } = get();
    if (!videoElement) return;

    if (!env.VITE_FILM_AUTOSTART) {
      set({ fallback: "play-button" });
      return;
    }

    // Each attempt takes a ticket; cancelStart() moves the counter on, and
    // an attempt whose ticket is stale stops instead of retrying muted.
    const ticket = ++startTicket;

    try {
      videoElement.muted = false;
      await videoElement.play();
      if (ticket !== startTicket) return;
      set({ fallback: "autoplay" });
      return;
    } catch {
      if (ticket !== startTicket) return;
      // Fall through to muted.
    }

    try {
      videoElement.muted = true;
      await videoElement.play();
      if (ticket !== startTicket) return;
      set({ fallback: "muted" });
      return;
    } catch {
      if (ticket !== startTicket) return;
      set({ fallback: "play-button" });
    }
  },

  cancelStart: () => {
    startTicket += 1;
  },

  reveal: () => set({ isRevealed: true, isAutomaticReveal: false }),
  revealAutomatically: () => set({ isRevealed: true, isAutomaticReveal: true }),
  revealAtChoice: () => set({ isRevealed: true, isAutomaticReveal: false, startAtChoice: true }),
  hide: () => set({ isRevealed: false, isAutomaticReveal: false }),
  reset: () => set({ isPrimed: false, fallback: "autoplay" }),
}));
