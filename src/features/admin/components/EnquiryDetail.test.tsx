import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { AdminEnquiryRow } from "../lib/adminEnquiries";
import { EnquiryDetail } from "./EnquiryDetail";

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

describe("EnquiryDetail", () => {
  it("shows the full message, name and a mailto link for the email", () => {
    render(<EnquiryDetail enquiry={enquiry()} onStatusChange={vi.fn()} onToggleRead={vi.fn()} />);

    expect(screen.getByText("Jess Carter")).toBeInTheDocument();
    expect(screen.getByText("Is this still available in a size 32?")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "jess@example.com" })).toHaveAttribute("href", "mailto:jess@example.com");
  });

  it("shows a product link only when the enquiry has one", () => {
    const { rerender } = render(
      <EnquiryDetail enquiry={enquiry({ productSlug: null })} onStatusChange={vi.fn()} onToggleRead={vi.fn()} />
    );
    expect(screen.queryByRole("link", { name: /View product/ })).not.toBeInTheDocument();

    rerender(
      <EnquiryDetail
        enquiry={enquiry({ productSlug: "sample-belt", productName: "Sample Belt" })}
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
    render(<EnquiryDetail enquiry={enquiry({ isRead: false })} onStatusChange={vi.fn()} onToggleRead={onToggleRead} />);

    const button = screen.getByRole("button", { name: "Mark read" });
    await user.click(button);
    expect(onToggleRead).toHaveBeenCalledTimes(1);
  });

  it("shows 'Mark unread' for a read enquiry", () => {
    render(<EnquiryDetail enquiry={enquiry({ isRead: true })} onStatusChange={vi.fn()} onToggleRead={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Mark unread" })).toBeInTheDocument();
  });

  it("offers the current status as an option even when it isn't one of the three curated ones", () => {
    render(<EnquiryDetail enquiry={enquiry({ status: "legacy-value" })} onStatusChange={vi.fn()} onToggleRead={vi.fn()} />);
    expect(screen.getByRole("combobox")).toHaveTextContent("legacy-value");
  });
});
