import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  useLatestPublish,
  publishMutate,
  publishState,
  toastSuccess,
  toastError,
} = vi.hoisted(() => ({
  useLatestPublish: vi.fn(),
  publishMutate: vi.fn(),
  publishState: { isPending: false },
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("../lib/adminPublish", async () => {
  const actual = await vi.importActual<typeof import("../lib/adminPublish")>(
    "../lib/adminPublish",
  );
  return {
    ...actual,
    useLatestPublish,
    usePublishSite: () => ({
      mutate: publishMutate,
      isPending: publishState.isPending,
    }),
  };
});
vi.mock("sonner", () => ({
  toast: { success: toastSuccess, error: toastError },
}));

import { SITE_UPDATING_WINDOW_MS } from "../lib/adminPublish";
import { PublishPanel } from "./PublishPanel";

const NOW = new Date("2026-12-19T07:30:00.000Z");

function latest(data: string | null, extra: Record<string, unknown> = {}) {
  return { data, isPending: false, isError: false, ...extra };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  publishState.isPending = false;
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("PublishPanel", () => {
  it("says the site hasn't been published from the admin yet", () => {
    useLatestPublish.mockReturnValue(latest(null));
    render(<PublishPanel />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Not published from the admin yet.",
    );
    expect(
      screen.getByRole("button", { name: "Publish changes" }),
    ).toBeEnabled();
  });

  it("shows 'Site updating' right after a publish", () => {
    useLatestPublish.mockReturnValue(
      latest(new Date(NOW.getTime() - 60_000).toISOString()),
    );
    render(<PublishPanel />);
    expect(screen.getByRole("status")).toHaveTextContent(
      /^Site updating\. Published /,
    );
  });

  it("switches to 'Last published' on its own once the updating window passes", () => {
    useLatestPublish.mockReturnValue(
      latest(
        new Date(
          NOW.getTime() - SITE_UPDATING_WINDOW_MS + 10_000,
        ).toISOString(),
      ),
    );
    render(<PublishPanel />);
    expect(screen.getByRole("status")).toHaveTextContent(/^Site updating/);

    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    expect(screen.getByRole("status")).toHaveTextContent(/^Last published /);
  });

  it("publishes on click and confirms with a toast", () => {
    useLatestPublish.mockReturnValue(latest(null));
    publishMutate.mockImplementation(
      (_vars: unknown, options: { onSuccess: () => void }) =>
        options.onSuccess(),
    );
    render(<PublishPanel />);

    fireEvent.click(screen.getByRole("button", { name: "Publish changes" }));

    expect(publishMutate).toHaveBeenCalledTimes(1);
    expect(toastSuccess).toHaveBeenCalledWith(
      "Publishing your changes. The site usually updates within a few minutes.",
    );
  });

  it("shows the cooldown message when the database refuses a second publish", () => {
    useLatestPublish.mockReturnValue(latest(null));
    publishMutate.mockImplementation(
      (_vars: unknown, options: { onError: (error: unknown) => void }) =>
        options.onError({
          message:
            "publish_cooldown: the site was published less than a minute ago",
        }),
    );
    render(<PublishPanel />);

    fireEvent.click(screen.getByRole("button", { name: "Publish changes" }));

    expect(toastError).toHaveBeenCalledWith(
      "The site was published less than a minute ago. Please try again in a moment.",
    );
  });

  it("disables the button while a publish is in flight, so a double tap can't send two", () => {
    useLatestPublish.mockReturnValue(latest(null));
    publishState.isPending = true;
    render(<PublishPanel />);
    expect(screen.getByRole("button", { name: "Publishing…" })).toBeDisabled();
  });

  it("says so when the last publish time can't be loaded", () => {
    useLatestPublish.mockReturnValue(latest(null, { isError: true }));
    render(<PublishPanel />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Couldn't load when the site was last published.",
    );
  });
});
