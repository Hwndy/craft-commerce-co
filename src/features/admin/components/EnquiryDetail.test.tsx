import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { AdminEnquiryRow } from "../lib/adminEnquiries";
import { EnquiryDetail, type EnquiryDetailProps } from "./EnquiryDetail";

function enquiry(overrides: Partial<AdminEnquiryRow> = {}): AdminEnquiryRow {
  return {
    id: "e1",
    productId: null,
    productName: null,
    productSlug: null,
    name: "Jess Carter",
    email: "jess@example.com",
    message: "Is this still available in a size 32?",
    status: "new",
    isRead: false,
    createdAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

function renderDetail(overrides: Partial<EnquiryDetailProps> = {}) {
  return render(
    <EnquiryDetail
      enquiry={enquiry()}
      statusPending={false}
      readPending={false}
      onStatusChange={vi.fn()}
      onToggleRead={vi.fn()}
      {...overrides}
    />
  );
}

describe("EnquiryDetail", () => {
  it("shows the full message, name and a mailto link for the email", () => {
    renderDetail();

    expect(screen.getByText("Jess Carter")).toBeInTheDocument();
    expect(screen.getByText("Is this still available in a size 32?")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "jess@example.com" })).toHaveAttribute("href", "mailto:jess@example.com");
  });

  it("shows a product link only when the enquiry has one", () => {
    const { rerender } = render(
      <EnquiryDetail
        enquiry={enquiry({ productSlug: null })}
        statusPending={false}
        readPending={false}
        onStatusChange={vi.fn()}
        onToggleRead={vi.fn()}
      />
    );
    expect(screen.queryByRole("link", { name: /View product/ })).not.toBeInTheDocument();

    rerender(
      <EnquiryDetail
        enquiry={enquiry({ productSlug: "sample-belt", productName: "Sample Belt" })}
        statusPending={false}
        readPending={false}
        onStatusChange={vi.fn()}
        onToggleRead={vi.fn()}
      />
    );
    expect(screen.getByRole("link", { name: /View product: Sample Belt/ })).toHaveAttribute(
      "href",
      "/shop/sample-belt"
    );
  });

  it("shows 'Mark read' for an unread enquiry and calls onToggleRead when clicked", async () => {
    const onToggleRead = vi.fn();
    const user = userEvent.setup();
    renderDetail({ enquiry: enquiry({ isRead: false }), onToggleRead });

    const button = screen.getByRole("button", { name: "Mark read" });
    await user.click(button);
    expect(onToggleRead).toHaveBeenCalledTimes(1);
  });

  it("shows 'Mark unread' for a read enquiry", () => {
    renderDetail({ enquiry: enquiry({ isRead: true }) });
    expect(screen.getByRole("button", { name: "Mark unread" })).toBeInTheDocument();
  });

  it("offers the current status as an option even when it isn't one of the three curated ones", () => {
    renderDetail({ enquiry: enquiry({ status: "legacy-value" }) });
    expect(screen.getByRole("combobox")).toHaveTextContent("legacy-value");
  });

  // Found in review (CodeRabbit, PR #48): `status` has no check
  // constraint (0003), so an empty string is a value this column could
  // hold, however it got there — Radix's own Select.Item throws for an
  // empty-string value (reserved to mean "clear the selection"), which
  // would crash this whole drawer rather than just show an odd status.
  it("doesn't crash when the enquiry's status is an empty string", () => {
    expect(() => renderDetail({ enquiry: enquiry({ status: "" }) })).not.toThrow();
  });

  // Found in review (Greptile, PR #48): without this, a second click on
  // the same control before the first write settled could let whichever
  // request reached the database last win, not whichever the admin
  // clicked last.
  it("disables the read/unread button while readPending is true", () => {
    renderDetail({ readPending: true });
    expect(screen.getByRole("button", { name: "Mark read" })).toBeDisabled();
  });

  it("disables the status select while statusPending is true", () => {
    renderDetail({ statusPending: true });
    expect(screen.getByRole("combobox")).toBeDisabled();
  });
});
