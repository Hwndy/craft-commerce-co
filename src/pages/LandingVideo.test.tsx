import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useFilmControllerStore } from "@/features/film/filmControllerStore";
import { useGateStore } from "@/features/film/gateStore";

const requestFullscreen = vi.fn().mockResolvedValue(undefined);
vi.mock("@/features/film/lib/fullscreen", () => ({
  requestFullscreen: (...args: unknown[]) => requestFullscreen(...args),
}));

// Real network/Supabase calls aren't available here — this is best-effort
// preloading (preload.ts's own comment), irrelevant to what this test
// checks, so a no-op stub is enough.
vi.mock("@/features/entry/preload", () => ({
  preloadFilmAssets: vi.fn().mockResolvedValue(undefined),
}));

import LandingVideo from "./LandingVideo";

function renderLanding() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <LandingVideo />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

// A real /gallery route (a plain marker, not the actual lazy Gallery page)
// so the already-unlocked-redirect tests below can assert on where the
// router actually ended up, the same way a real visitor's URL would change.
function renderLandingWithGalleryRoute() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route path="/" element={<LandingVideo />} />
          <Route path="/gallery" element={<div data-testid="gallery-marker" />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("LandingVideo", () => {
  beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
  });

  afterEach(() => {
    requestFullscreen.mockClear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    useGateStore.setState({ version: null, isUnlocked: false, percent: 0, duration: 0 });
    useFilmControllerStore.setState({ isRevealed: false, isAutomaticReveal: false, startAtChoice: false });
  });

  // docs/decisions.md D-74: real browsers require the Fullscreen API to be
  // requested within a fresh user gesture — FilmStage.tsx's own
  // isRevealed-driven request fires seconds later, from an async `ended`/
  // timer callback, well outside that window. This must happen here,
  // synchronously inside the actual click, to land the film full screen
  // on arrival (FR-2.1) on a real device rather than silently no-oping.
  it("requests fullscreen on document.documentElement synchronously within the click gesture", async () => {
    renderLanding();
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Enter ALL LIFE" }));

    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    expect(requestFullscreen).toHaveBeenCalledWith(document.documentElement);
  });

  it("does not request fullscreen again on a second click (already started)", async () => {
    renderLanding();
    const user = userEvent.setup();
    const enter = screen.getByRole("button", { name: "Enter ALL LIFE" });

    await user.click(enter);
    await user.click(enter);

    expect(requestFullscreen).toHaveBeenCalledTimes(1);
  });

  // Client feedback reversed D-97's automatic redirect (docs/decisions.md):
  // a returning, already-unlocked visitor must still see the landing seal
  // on `/` — only clicking through skips rewatching the whole film, landing
  // them on FilmStage's Replay/Continue screen instead.
  describe("returning-visitor choice", () => {
    it("does not redirect automatically on mount, even when this device has already unlocked the film", () => {
      useGateStore.setState({ version: 3, isUnlocked: true });

      renderLandingWithGalleryRoute();

      expect(screen.queryByTestId("gallery-marker")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Enter ALL LIFE" })).toBeInTheDocument();
    });

    it("does not redirect automatically on mount while the gate hasn't resolved yet (version still null)", () => {
      renderLandingWithGalleryRoute();

      expect(screen.queryByTestId("gallery-marker")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Enter ALL LIFE" })).toBeInTheDocument();
    });

    it("clicking through when already unlocked goes straight to /gallery for the Replay/Continue choice, skipping the transition sequence", async () => {
      useGateStore.setState({ version: 3, isUnlocked: true });
      const user = userEvent.setup();
      renderLandingWithGalleryRoute();

      await user.click(screen.getByRole("button", { name: "Enter ALL LIFE" }));

      expect(await screen.findByTestId("gallery-marker")).toBeInTheDocument();
      expect(useFilmControllerStore.getState()).toMatchObject({
        isRevealed: true,
        isAutomaticReveal: false,
        startAtChoice: true,
      });
      // The usual transition-clip/prime/fullscreen machinery is for the
      // entry sequence this path deliberately skips.
      expect(requestFullscreen).not.toHaveBeenCalled();
    });

    it("a normal click (not yet unlocked) still runs the full entry sequence, unaffected", async () => {
      const user = userEvent.setup();
      renderLanding();

      await user.click(screen.getByRole("button", { name: "Enter ALL LIFE" }));

      expect(screen.getByRole("button", { name: "Skip entry animation" })).toBeInTheDocument();
      expect(requestFullscreen).toHaveBeenCalledWith(document.documentElement);
      expect(useFilmControllerStore.getState().startAtChoice).toBe(false);
    });

    it("a gate update to unlocked after a normal click has already started does not redirect or restart anything", async () => {
      const user = userEvent.setup();
      renderLandingWithGalleryRoute();

      await user.click(screen.getByRole("button", { name: "Enter ALL LIFE" }));
      useGateStore.setState({ version: 3, isUnlocked: true });

      expect(screen.queryByTestId("gallery-marker")).not.toBeInTheDocument();
    });
  });
});
