import { describe, expect, it } from "vitest";

import { enquiriesToCsv, type AdminEnquiryRow } from "./adminEnquiries";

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
});
