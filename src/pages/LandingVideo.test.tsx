import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

  // Owner-reported regression: a device that had already watched the film
  // still got shown it again on every fresh "/" load — the persisted
  // "unlocked" flag (gateStore.ts, D-07) was only ever consulted by a
  // direct /gallery deep link, never by the landing page itself.
  describe("already-unlocked redirect", () => {
    it("redirects straight to /gallery when this device has already unlocked the film", async () => {
      useGateStore.setState({ version: 3, isUnlocked: true });

      renderLandingWithGalleryRoute();

      expect(await screen.findByTestId("gallery-marker")).toBeInTheDocument();
    });

    it("does not redirect while the gate hasn't resolved yet (version still null)", () => {
      renderLandingWithGalleryRoute();

      expect(screen.queryByTestId("gallery-marker")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Enter ALL LIFE" })).toBeInTheDocument();
    });

    it("does not redirect when the gate has resolved but this device hasn't unlocked it", () => {
      useGateStore.setState({ version: 3, isUnlocked: false });

      renderLandingWithGalleryRoute();

      expect(screen.queryByTestId("gallery-marker")).not.toBeInTheDocument();
    });

    it("lets an already-started click-through finish instead of yanking the visitor away mid-sequence", async () => {
      const user = userEvent.setup();
      renderLandingWithGalleryRoute();

      await user.click(screen.getByRole("button", { name: "Enter ALL LIFE" }));
      useGateStore.setState({ version: 3, isUnlocked: true });

      expect(screen.queryByTestId("gallery-marker")).not.toBeInTheDocument();
    });
  });
});
