import { describe, expect, it, vi } from "vitest";

// Same "mock the real supabase client directly" approach as
// adminEnquiries.test.ts.
const { fromMock } = vi.hoisted(() => ({ fromMock: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ supabase: { from: fromMock } }));

import {
  fetchLatestPublishedAt,
  formatPublishedAt,
  publishErrorMessage,
  publishStatus,
  requestSitePublish,
  SITE_UPDATING_WINDOW_MS,
} from "./adminPublish";

const PUBLISHED = "2026-12-19T07:30:00.000Z";
const publishedMs = new Date(PUBLISHED).getTime();

describe("publishStatus", () => {
  it("is 'never' when the site has not been published from the admin", () => {
    expect(publishStatus(null, new Date())).toEqual({ kind: "never" });
  });

  it("is 'never' for an unreadable timestamp rather than showing 'Invalid Date'", () => {
    expect(publishStatus("not a date", new Date())).toEqual({ kind: "never" });
  });

  it("is 'updating' inside the window after a publish", () => {
    const status = publishStatus(
      PUBLISHED,
      new Date(publishedMs + SITE_UPDATING_WINDOW_MS - 1),
    );
    expect(status.kind).toBe("updating");
  });

  it("stays 'updating' when the device clock is a little behind the server's", () => {
    expect(publishStatus(PUBLISHED, new Date(publishedMs - 5000)).kind).toBe(
      "updating",
    );
  });

  it("is 'published' once the window has passed", () => {
    const status = publishStatus(
      PUBLISHED,
      new Date(publishedMs + SITE_UPDATING_WINDOW_MS),
    );
    expect(status).toEqual({
      kind: "published",
      publishedAt: new Date(PUBLISHED),
    });
  });
});

describe("formatPublishedAt", () => {
  it("uses British day-month order and a 24-hour time", () => {
    expect(formatPublishedAt(new Date(PUBLISHED), "UTC")).toBe(
      "19 Dec 2026, 07:30",
    );
  });
});

describe("publishErrorMessage", () => {
  it("explains the one-minute cooldown in plain words", () => {
    const error = {
      message:
        "publish_cooldown: the site was published less than a minute ago",
      code: "P0001",
    };
    expect(publishErrorMessage(error)).toBe(
      "The site was published less than a minute ago. Please try again in a moment.",
    );
  });

  it("falls back to a general message for anything else, without leaking the raw error", () => {
    expect(
      publishErrorMessage(
        new Error(
          'new row violates row-level security policy for table "site_publishes"',
        ),
      ),
    ).toBe("Couldn't publish your changes. Please try again.");
    expect(publishErrorMessage(undefined)).toBe(
      "Couldn't publish your changes. Please try again.",
    );
  });
});

describe("fetchLatestPublishedAt", () => {
  function makeLatestChain(result: { data: unknown; error: unknown }) {
    const chain = {
      select: vi.fn(() => chain),
      order: vi.fn(() => chain),
      limit: vi.fn(() => chain),
      maybeSingle: vi.fn(() => Promise.resolve(result)),
    };
    return chain;
  }

  it("reads only the newest row's time", async () => {
    const chain = makeLatestChain({
      data: { requested_at: PUBLISHED },
      error: null,
    });
    fromMock.mockReturnValueOnce(chain);
    await expect(fetchLatestPublishedAt()).resolves.toBe(PUBLISHED);
    expect(fromMock).toHaveBeenCalledWith("site_publishes");
    expect(chain.order).toHaveBeenCalledWith("requested_at", {
      ascending: false,
    });
    expect(chain.limit).toHaveBeenCalledWith(1);
  });

  it("returns null when there are no publishes yet", async () => {
    fromMock.mockReturnValueOnce(makeLatestChain({ data: null, error: null }));
    await expect(fetchLatestPublishedAt()).resolves.toBeNull();
  });

  it("throws the Supabase error", async () => {
    const error = { message: "boom" };
    fromMock.mockReturnValueOnce(makeLatestChain({ data: null, error }));
    await expect(fetchLatestPublishedAt()).rejects.toBe(error);
  });
});

describe("requestSitePublish", () => {
  function makeInsertChain(result: { data: unknown; error: unknown }) {
    const chain = {
      insert: vi.fn(() => chain),
      select: vi.fn(() => chain),
      single: vi.fn(() => Promise.resolve(result)),
    };
    return chain;
  }

  it("inserts an empty row (the database sets who and when) and returns the server's time", async () => {
    const chain = makeInsertChain({
      data: { requested_at: PUBLISHED },
      error: null,
    });
    fromMock.mockReturnValueOnce(chain);
    await expect(requestSitePublish()).resolves.toBe(PUBLISHED);
    expect(fromMock).toHaveBeenCalledWith("site_publishes");
    expect(chain.insert).toHaveBeenCalledWith({});
  });

  it("throws the Supabase error, e.g. the cooldown", async () => {
    const error = {
      message:
        "publish_cooldown: the site was published less than a minute ago",
    };
    fromMock.mockReturnValueOnce(makeInsertChain({ data: null, error }));
    await expect(requestSitePublish()).rejects.toBe(error);
  });
});
