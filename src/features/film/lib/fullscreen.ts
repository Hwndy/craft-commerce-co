/**
 * Thin wrapper around the Fullscreen API (desktop and Android) plus,
 * since a real iPhone check finally confirmed it's needed, iOS Safari's
 * own native video fullscreen as a fallback.
 *
 * iPhone Safari doesn't support requestFullscreen() on arbitrary elements
 * (document.fullscreenEnabled is false there), so that part of this file
 * still naturally no-ops on iOS. The original design (phases/
 * PHASE-1-entry-to-film.md T11, "on iPhone use the layer only") stopped
 * there deliberately, to avoid HTMLVideoElement.webkitEnterFullscreen(),
 * which hands control to Safari's own native player chrome (play/pause/
 * scrubber) instead of this app's custom FilmControls. A real iPhone
 * check (reported by the owner) showed the CSS fixed/100dvh layer alone
 * doesn't read as full screen there at all — no rotation, browser UI
 * still visible — so this now calls webkitEnterFullscreen() on the film's
 * own <video> as an iOS-only fallback once the generic API is confirmed
 * unsupported, trading the custom controls for a real full-screen,
 * auto-rotating player on that one platform (owner's explicit choice).
 *
 * Client feedback (docs/decisions.md D-71): "rotate screen to landscape
 * mode and watch... without seeing tab list" — once in Fullscreen-API
 * fullscreen, also tries screen.orientation.lock("landscape"); an Android
 * Chrome capability specifically. iOS's native video fullscreen already
 * rotates to match the video itself, with no separate lock API needed or
 * available.
 */
interface WebkitFullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface WebkitFullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface WebkitVideoElement extends HTMLVideoElement {
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
  webkitDisplayingFullscreen?: boolean;
}

interface LockableScreenOrientation extends ScreenOrientation {
  lock?: (orientation: "landscape" | "portrait") => Promise<void>;
}

async function lockLandscapeOrientation(): Promise<void> {
  const orientation = typeof screen !== "undefined" ? (screen.orientation as LockableScreenOrientation) : undefined;
  if (!orientation || typeof orientation.lock !== "function") return;
  try {
    await orientation.lock("landscape");
  } catch {
    // Not supported (iOS Safari has no such API at all) or refused —
    // the fixed/100dvh fullscreen layer already works in portrait too.
  }
}

function unlockOrientation(): void {
  const orientation = typeof screen !== "undefined" ? screen.orientation : undefined;
  if (!orientation || typeof orientation.unlock !== "function") return;
  try {
    orientation.unlock();
  } catch {
    // Nothing useful to do if the browser refuses.
  }
}

export function isFullscreenSupported(): boolean {
  return typeof document !== "undefined" && Boolean(document.fullscreenEnabled);
}

/** True only where HTMLVideoElement exposes iOS Safari's own native fullscreen. */
export function supportsNativeVideoFullscreen(video: HTMLVideoElement | null | undefined): boolean {
  return typeof (video as WebkitVideoElement | null | undefined)?.webkitEnterFullscreen === "function";
}

/**
 * True if *any* element is the browser's real Fullscreen-API element, or
 * (iOS) if `video` is the one currently in its own native fullscreen.
 */
export function isFullscreenActive(video?: HTMLVideoElement | null): boolean {
  if (typeof document !== "undefined") {
    const doc = document as WebkitFullscreenDocument;
    if (doc.fullscreenElement ?? doc.webkitFullscreenElement) return true;
  }
  return Boolean((video as WebkitVideoElement | null | undefined)?.webkitDisplayingFullscreen);
}

/**
 * `video`, when given, is the film's own <video> — used only as the iOS
 * fallback once `element`'s generic Fullscreen API request is confirmed
 * unsupported; `element` itself is never touched on that path.
 */
export async function requestFullscreen(element: HTMLElement, video?: HTMLVideoElement | null): Promise<void> {
  if (isFullscreenSupported()) {
    const target = element as WebkitFullscreenElement;
    try {
      if (typeof target.requestFullscreen === "function") {
        await target.requestFullscreen();
      } else if (typeof target.webkitRequestFullscreen === "function") {
        await target.webkitRequestFullscreen();
      }
    } catch {
      // Can be rejected (gesture too stale, user declined, etc.). The CSS
      // fixed/100dvh layer already reads as full-screen either way.
      return;
    }
    await lockLandscapeOrientation();
    return;
  }

  if (supportsNativeVideoFullscreen(video)) {
    try {
      (video as WebkitVideoElement).webkitEnterFullscreen!();
    } catch {
      // Refused (no loaded source yet, no gesture credit, etc.) — the CSS
      // layer still renders underneath either way.
    }
  }
}

export async function exitFullscreenIfActive(video?: HTMLVideoElement | null): Promise<void> {
  const doc = document as WebkitFullscreenDocument;
  const activeElement = doc.fullscreenElement ?? doc.webkitFullscreenElement;
  if (activeElement) {
    unlockOrientation();
    try {
      if (typeof document.exitFullscreen === "function") {
        await document.exitFullscreen();
      } else if (typeof doc.webkitExitFullscreen === "function") {
        await doc.webkitExitFullscreen();
      }
    } catch {
      // Nothing useful to do if the browser refuses to exit.
    }
    return;
  }

  const webkitVideo = video as WebkitVideoElement | null | undefined;
  if (webkitVideo?.webkitDisplayingFullscreen && typeof webkitVideo.webkitExitFullscreen === "function") {
    try {
      webkitVideo.webkitExitFullscreen();
    } catch {
      // Nothing useful to do if the browser refuses to exit.
    }
  }
}
