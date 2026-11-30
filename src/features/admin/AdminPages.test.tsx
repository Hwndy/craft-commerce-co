import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Ref } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { useAdminPagesMock } = vi.hoisted(() => ({ useAdminPagesMock: vi.fn() }));
vi.mock("./lib/adminPages", () => ({ useAdminPages: useAdminPagesMock }));

const { pageFormPropsSpy } = vi.hoisted(() => ({ pageFormPropsSpy: vi.fn() }));
vi.mock("./components/PageForm", async () => {
  const { forwardRef, useImperativeHandle } = await import("react");
  return {
    // Same stubbing approach AdminPhotos.test.tsx uses for PhotoSetForm —
    // these tests are about the list/drawer wiring, not the form's own
    // fields (that's PageForm.test.tsx's job).
    PageForm: forwardRef(function PageFormStub(
      props: { page: { title: string }; onClose: () => void },
      ref: Ref<{ confirmClose: () => boolean }>
    ) {
      pageFormPropsSpy(props);
      useImperativeHandle(ref, () => ({ confirmClose: () => true }));
      return (
        <div data-testid="page-form">
          <span>Form for: {props.page.title}</span>
          <button type="button" onClick={props.onClose}>
            Simulate close
          </button>
        </div>
      );
    }),
  };
});

import AdminPages from "./AdminPages";

function page(key: "contact" | "home-meta", title: string) {
  return { key, title, bodyMarkdown: "", seoTitle: null, seoDescription: null, updatedAt: "2026-01-01T00:00:00Z" };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("AdminPages", () => {
  it("renders one card per page", () => {
    useAdminPagesMock.mockReturnValue({
      data: [page("contact", "Contact"), page("home-meta", "Home")],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    render(<AdminPages />);
    expect(screen.getByRole("button", { name: /Contact/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Home/ })).toBeInTheDocument();
  });

  it("shows a retry state when the fetch fails, not the page cards", () => {
    const refetch = vi.fn();
    useAdminPagesMock.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch });

    render(<AdminPages />);
    expect(screen.getByText("Couldn't load pages.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Contact/ })).not.toBeInTheDocument();
  });

  it("opens the drawer with the clicked page's own form", async () => {
    const user = userEvent.setup();
    useAdminPagesMock.mockReturnValue({
      data: [page("contact", "Contact"), page("home-meta", "Home")],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    render(<AdminPages />);
    await user.click(screen.getByRole("button", { name: /Contact/ }));

    expect(screen.getByTestId("page-form")).toHaveTextContent("Form for: Contact");
    expect(pageFormPropsSpy).toHaveBeenCalledWith(expect.objectContaining({ page: expect.objectContaining({ key: "contact" }) }));
  });

  it("closes the drawer when the form calls onClose", async () => {
    const user = userEvent.setup();
    useAdminPagesMock.mockReturnValue({
      data: [page("contact", "Contact")],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    render(<AdminPages />);
    await user.click(screen.getByRole("button", { name: /Contact/ }));
    expect(screen.getByTestId("page-form")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Simulate close" }));
    expect(screen.queryByTestId("page-form")).not.toBeInTheDocument();
  });
});
