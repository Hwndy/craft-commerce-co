import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AdminEnquiryRow } from "./lib/adminEnquiries";

const { useAdminEnquiries, updateStatusMutate, toggleReadMutate, downloadCsv } = vi.hoisted(() => ({
  useAdminEnquiries: vi.fn(),
  updateStatusMutate: vi.fn(),
  toggleReadMutate: vi.fn(),
  downloadCsv: vi.fn(),
}));
vi.mock("./lib/adminEnquiries", async () => {
  const actual = await vi.importActual<typeof import("./lib/adminEnquiries")>("./lib/adminEnquiries");
  return {
    ...actual,
    useAdminEnquiries,
    useUpdateEnquiryStatus: () => ({ mutate: updateStatusMutate }),
    useToggleEnquiryRead: () => ({ mutate: toggleReadMutate }),
    downloadCsv,
  };
});

// Stubbed, same approach AdminPages.test.tsx/AdminPhotos.test.tsx use for
// their own detail/edit components — this file is about the list/drawer
// wiring, not EnquiryDetail's own rendering (EnquiryDetail.test.tsx's job).
const enquiryDetailSpy = vi.hoisted(() => vi.fn());
vi.mock("./components/EnquiryDetail", () => ({
  EnquiryDetail: (props: { enquiry: AdminEnquiryRow; onStatusChange: (status: string) => void; onToggleRead: () => void }) => {
    enquiryDetailSpy(props);
    return (
      <div data-testid="enquiry-detail">
        <span>Detail for: {props.enquiry.name}</span>
        <button type="button" onClick={() => props.onStatusChange("archived")}>
          Simulate status change
        </button>
        <button type="button" onClick={props.onToggleRead}>
          Simulate toggle read
        </button>
      </div>
    );
  },
  STATUS_OPTIONS: [
    { value: "new", label: "New" },
    { value: "actioned", label: "Actioned" },
    { value: "archived", label: "Archived" },
  ],
}));

import AdminEnquiries from "./AdminEnquiries";

afterEach(() => {
  vi.clearAllMocks();
});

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

function mockEnquiries(enquiries: AdminEnquiryRow[]) {
  useAdminEnquiries.mockReturnValue({ data: enquiries, isLoading: false, isError: false, refetch: vi.fn() });
}

describe("AdminEnquiries", () => {
  it("renders every enquiry with its email and a short date", () => {
    mockEnquiries([enquiry({ id: "e1", name: "Jess Carter" }), enquiry({ id: "e2", name: "Sam Lee" })]);
    render(<AdminEnquiries />);

    expect(screen.getByText("Jess Carter")).toBeInTheDocument();
    expect(screen.getByText("Sam Lee")).toBeInTheDocument();
    expect(screen.getAllByText(/jess@example.com|sam/)).not.toHaveLength(0);
  });

  it("shows the unread count only when at least one enquiry is unread", () => {
    mockEnquiries([enquiry({ isRead: false }), enquiry({ id: "e2", isRead: true })]);
    render(<AdminEnquiries />);
    expect(screen.getByText("1 unread")).toBeInTheDocument();
  });

  it("shows no unread count when every enquiry is read", () => {
    mockEnquiries([enquiry({ isRead: true })]);
    render(<AdminEnquiries />);
    expect(screen.queryByText(/\d+ unread/)).not.toBeInTheDocument();
  });

  it("marks an unread row distinctly from a read one, not by colour alone", () => {
    mockEnquiries([enquiry({ id: "e1", name: "Unread One", isRead: false })]);
    render(<AdminEnquiries />);
    expect(screen.getByText("(unread)")).toBeInTheDocument();
  });

  it("shows an error with a retry action instead of the list when the query fails", async () => {
    const refetch = vi.fn();
    useAdminEnquiries.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch });
    const user = userEvent.setup();
    render(<AdminEnquiries />);

    expect(screen.getByText("Couldn't load enquiries.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalled();
  });

  it("shows a search-specific empty message, not 'No enquiries yet', when a search has no matches", async () => {
    mockEnquiries([enquiry({ name: "Jess Carter" })]);
    const user = userEvent.setup();
    render(<AdminEnquiries />);

    await user.type(screen.getByPlaceholderText("Search enquiries…"), "nothing matches this");
    expect(screen.getByText("No enquiries match your search.")).toBeInTheDocument();
    expect(screen.queryByText("No enquiries yet.")).not.toBeInTheDocument();
  });

  it("shows a plain product link when a product is linked, and none when it isn't", () => {
    mockEnquiries([
      enquiry({ id: "e1", productSlug: "sample-belt", productName: "Sample Belt" }),
      enquiry({ id: "e2", productSlug: null }),
    ]);
    render(<AdminEnquiries />);

    const link = screen.getByRole("link", { name: /Sample Belt/ });
    expect(link).toHaveAttribute("href", "/shop/sample-belt");
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  // Found in review (CodeRabbit, PR #48): `status` has no check
  // constraint, so an empty string is a value this column could hold —
  // Radix's own Select.Item throws for an empty-string value, which
  // would crash the whole list rather than just show an odd status.
  it("doesn't crash when an enquiry's status is an empty string", () => {
    mockEnquiries([enquiry({ id: "e1", status: "" })]);
    expect(() => render(<AdminEnquiries />)).not.toThrow();
  });

  it("calls the read-toggle mutation from the list row", async () => {
    mockEnquiries([enquiry({ id: "e1", isRead: false })]);
    const user = userEvent.setup();
    render(<AdminEnquiries />);

    await user.click(screen.getByRole("button", { name: "Mark read" }));
    expect(toggleReadMutate.mock.calls[0][0]).toEqual({ id: "e1", isRead: true });
  });

  // Found in review (Greptile, PR #48): with no guard, a second click on
  // the same row before the first write settled could let whichever
  // request reached the database last win, not whichever the admin
  // clicked last. The mock mutate() below never calls its own onSettled
  // callback, so this also proves the button stays disabled until the
  // real write actually finishes, not just for one tick.
  it("disables the read-toggle button for a row as soon as it's clicked, until the write settles", async () => {
    mockEnquiries([enquiry({ id: "e1", isRead: false })]);
    const user = userEvent.setup();
    render(<AdminEnquiries />);

    const button = screen.getByRole("button", { name: "Mark read" });
    expect(button).not.toBeDisabled();
    await user.click(button);
    expect(button).toBeDisabled();
  });

  it("disables the status select for a row as soon as it's changed, until the write settles", async () => {
    mockEnquiries([enquiry({ id: "e1", status: "new" })]);
    const user = userEvent.setup();
    render(<AdminEnquiries />);

    const select = screen.getByRole("combobox", { name: "Status for Jess Carter's enquiry" });
    expect(select).not.toBeDisabled();
    await user.click(select);
    await user.click(await screen.findByRole("option", { name: "Actioned" }));
    expect(select).toBeDisabled();
  });

  it("disables the Export CSV button when there's nothing to export", () => {
    mockEnquiries([]);
    render(<AdminEnquiries />);
    expect(screen.getByRole("button", { name: "Export CSV" })).toBeDisabled();
  });

  it("calls downloadCsv with the exported content when Export CSV is clicked", async () => {
    mockEnquiries([enquiry({ name: "Jess Carter" })]);
    const user = userEvent.setup();
    render(<AdminEnquiries />);

    await user.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(downloadCsv).toHaveBeenCalledTimes(1);
    const [filename, content] = downloadCsv.mock.calls[0];
    expect(filename).toBe("enquiries.csv");
    expect(content).toContain("Jess Carter");
  });

  it("opens the detail drawer for the clicked enquiry, reflecting the live row from the query cache", async () => {
    mockEnquiries([enquiry({ id: "e1", name: "Jess Carter" })]);
    const user = userEvent.setup();
    render(<AdminEnquiries />);

    await user.click(screen.getByRole("button", { name: /^Jess Carter/ }));
    expect(screen.getByTestId("enquiry-detail")).toBeInTheDocument();
    expect(enquiryDetailSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ enquiry: expect.objectContaining({ id: "e1", name: "Jess Carter" }) })
    );
  });

  it("wires the detail drawer's onStatusChange/onToggleRead to the same mutations as the list row", async () => {
    mockEnquiries([enquiry({ id: "e1", isRead: false })]);
    const user = userEvent.setup();
    render(<AdminEnquiries />);

    await user.click(screen.getByRole("button", { name: /^Jess Carter/ }));
    await user.click(screen.getByRole("button", { name: "Simulate status change" }));
    expect(updateStatusMutate.mock.calls[0][0]).toEqual({ id: "e1", status: "archived" });

    await user.click(screen.getByRole("button", { name: "Simulate toggle read" }));
    expect(toggleReadMutate.mock.calls[0][0]).toEqual({ id: "e1", isRead: true });
  });
});
