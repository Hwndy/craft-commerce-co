import { describe, expect, it, vi } from "vitest";

// Mocked only for fetchAllEnquiries()'s own pagination tests below —
// enquiriesToCsv() never touches Supabase, so its tests above are
// unaffected. Same "mock the real supabase client directly" approach
// submitEnquiry.test.ts already uses, chosen here (rather than leaving
// fetchAllEnquiries() untested like the rest of this module's
// Supabase-calling code) because the pagination loop is genuinely easy
// to get subtly wrong and was exactly what review found broken.
function makeRangeChain(pages: Array<{ data: unknown[] | null; error: unknown }>) {
  let call = 0;
  const chain = {
    select: vi.fn(() => chain),
    order: vi.fn(() => chain),
    range: vi.fn(() => Promise.resolve(pages[Math.min(call++, pages.length - 1)])),
  };
  return chain;
}

// Same approach for updateEnquiryStatus/toggleEnquiryRead's own
// update().eq().select() chain — a separate, shorter chain shape than
// makeRangeChain's select().order().range() above.
function makeUpdateChain(result: { data: unknown[] | null; error: unknown }) {
  const chain = {
    update: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    select: vi.fn(() => Promise.resolve(result)),
  };
  return chain;
}

const { fromMock } = vi.hoisted(() => ({ fromMock: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ supabase: { from: fromMock } }));

import {
  enquiriesToCsv,
  fetchAllEnquiries,
  toggleEnquiryRead,
  updateEnquiryStatus,
  type AdminEnquiryRow,
} from "./adminEnquiries";

function rawEnquiry(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    product_id: null,
    products: null,
    name: `Visitor ${id}`,
    email: `${id}@example.com`,
    message: "Hello",
    status: "new",
    is_read: false,
    created_at: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

function enquiry(overrides: Partial<AdminEnquiryRow> = {}): AdminEnquiryRow {
  return {
    id: "e1",
    productId: null,
    productName: null,
    productSlug: null,
    name: "Jess Carter",
    email: "jess@example.com",
    message: "Is this still available?",
    status: "new",
    isRead: false,
    createdAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

describe("enquiriesToCsv", () => {
  it("has the expected header row", () => {
    const [header] = enquiriesToCsv([]).split("\r\n");
    expect(header).toBe('"Date","Name","Email","Product","Status","Read","Message"');
  });

  it("renders no data rows for an empty list", () => {
    expect(enquiriesToCsv([])).toBe('"Date","Name","Email","Product","Status","Read","Message"');
  });

  it("renders one row per enquiry, with the product name and a Yes/No read column", () => {
    const rows = enquiriesToCsv([
      enquiry({ productName: "Sample Belt", status: "actioned", isRead: true }),
    ]).split("\r\n");

    expect(rows).toHaveLength(2);
    expect(rows[1]).toBe(
      '"2026-12-01T10:00:00.000Z","Jess Carter","jess@example.com","Sample Belt","actioned","Yes","Is this still available?"'
    );
  });

  it("renders an empty Product field when the enquiry has none", () => {
    const [, row] = enquiriesToCsv([enquiry({ productName: null })]).split("\r\n");
    expect(row).toContain('"",');
  });

  it("escapes a double quote by doubling it", () => {
    const [, row] = enquiriesToCsv([enquiry({ name: 'Jess "J" Carter' })]).split("\r\n");
    expect(row).toContain('"Jess ""J"" Carter"');
  });

  it("keeps a comma inside a quoted field intact, rather than splitting the row", () => {
    const [, row] = enquiriesToCsv([enquiry({ message: "Available in black, or only tan?" })]).split("\r\n");
    expect(row.endsWith('"Available in black, or only tan?"')).toBe(true);
  });

  it("keeps an embedded newline inside one quoted field, rather than becoming a second CSV row", () => {
    const rows = enquiriesToCsv([enquiry({ message: "Line one\nLine two" })]).split("\r\n");
    // The real row-separator is \r\n — a lone \n inside the quoted message
    // field must not be mistaken for one by anything that reads this CSV.
    expect(rows).toHaveLength(2);
    expect(rows[1]).toContain('"Line one\nLine two"');
  });

  // CSV/formula injection (found in review, Greptile, PR #48, security):
  // name/email/message are visitor-controlled with no auth — a message
  // starting with one of these characters is an active formula the
  // instant the owner opens this export in a spreadsheet application.
  it.each(["=1+1", "+1+1", "-1+1", "@SUM(1,1)"])(
    "prefixes a leading-quote escape onto a formula-leading message (%s)",
    (formula) => {
      const [, row] = enquiriesToCsv([enquiry({ message: formula })]).split("\r\n");
      expect(row.endsWith(`"'${formula}"`)).toBe(true);
    }
  );

  it("still neutralises a formula-leading message that also contains quotes", () => {
    const [, row] = enquiriesToCsv([
      enquiry({ message: '=HYPERLINK("https://attacker.example","Open enquiry")' }),
    ]).split("\r\n");
    expect(row.endsWith('"\'=HYPERLINK(""https://attacker.example"",""Open enquiry"")"')).toBe(true);
  });

  it("doesn't alter a message that doesn't start with a formula character", () => {
    const [, row] = enquiriesToCsv([enquiry({ message: "Email me at =this-is-not-leading@example.com" })]).split(
      "\r\n"
    );
    expect(row.endsWith('"Email me at =this-is-not-leading@example.com"')).toBe(true);
  });
});

describe("fetchAllEnquiries", () => {
  it("returns every row from a single, short page", async () => {
    fromMock.mockReturnValue(makeRangeChain([{ data: [rawEnquiry("e1"), rawEnquiry("e2")], error: null }]));
    const rows = await fetchAllEnquiries();
    expect(rows.map((row) => row.id)).toEqual(["e1", "e2"]);
  });

  // The actual bug this guards: a first page that comes back exactly as
  // long as the requested page size must not be mistaken for "that's
  // everything" — found in review (Greptile, PR #48): past PostgREST's
  // own default 1,000-row ceiling, the old single-request version
  // silently dropped every older enquiry.
  it("keeps requesting further pages while a page comes back full, and stops once one comes back short", async () => {
    const fullPage = Array.from({ length: 1000 }, (_, i) => rawEnquiry(`full-${i}`));
    const shortPage = [rawEnquiry("last-1"), rawEnquiry("last-2")];
    const chain = makeRangeChain([
      { data: fullPage, error: null },
      { data: shortPage, error: null },
    ]);
    fromMock.mockReturnValue(chain);

    const rows = await fetchAllEnquiries();
    expect(rows).toHaveLength(1002);
    expect(rows.at(-1)?.id).toBe("last-2");
    expect(chain.range).toHaveBeenCalledTimes(2);
    expect(chain.range).toHaveBeenNthCalledWith(1, 0, 999);
    expect(chain.range).toHaveBeenNthCalledWith(2, 1000, 1999);
  });

  it("stops immediately on an empty table, without a second request", async () => {
    const chain = makeRangeChain([{ data: [], error: null }]);
    fromMock.mockReturnValue(chain);

    expect(await fetchAllEnquiries()).toEqual([]);
    expect(chain.range).toHaveBeenCalledTimes(1);
  });

  it("throws when a page's own query fails, rather than returning a partial result silently", async () => {
    fromMock.mockReturnValue(makeRangeChain([{ data: null, error: new Error("network blip") }]));
    await expect(fetchAllEnquiries()).rejects.toThrow("network blip");
  });
});

// Found in review (CodeRabbit, PR #48): PostgREST returns 200 with no
// error for an UPDATE an RLS policy matches zero rows for — `.update()`
// alone can't distinguish that from a genuine one-row success, so these
// must check the row `.select()`ed back, not just `error`.
describe("updateEnquiryStatus", () => {
  it("resolves when the update actually matched a row", async () => {
    fromMock.mockReturnValue(makeUpdateChain({ data: [{ id: "e1" }], error: null }));
    await expect(updateEnquiryStatus({ id: "e1", status: "actioned" })).resolves.toBeUndefined();
  });

  it("throws when the update matched no row, rather than silently reporting success", async () => {
    fromMock.mockReturnValue(makeUpdateChain({ data: [], error: null }));
    await expect(updateEnquiryStatus({ id: "e1", status: "actioned" })).rejects.toThrow();
  });

  it("throws the query's own error when there is one", async () => {
    fromMock.mockReturnValue(makeUpdateChain({ data: null, error: new Error("network blip") }));
    await expect(updateEnquiryStatus({ id: "e1", status: "actioned" })).rejects.toThrow("network blip");
  });
});

describe("toggleEnquiryRead", () => {
  it("resolves when the update actually matched a row", async () => {
    fromMock.mockReturnValue(makeUpdateChain({ data: [{ id: "e1" }], error: null }));
    await expect(toggleEnquiryRead({ id: "e1", isRead: true })).resolves.toBeUndefined();
  });

  it("throws when the update matched no row, rather than silently reporting success", async () => {
    fromMock.mockReturnValue(makeUpdateChain({ data: [], error: null }));
    await expect(toggleEnquiryRead({ id: "e1", isRead: true })).rejects.toThrow();
  });
});
