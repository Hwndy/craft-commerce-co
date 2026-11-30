import type { Ref } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import type { AdminPageRow } from "../lib/adminPages";

const { updateMutateAsync } = vi.hoisted(() => ({ updateMutateAsync: vi.fn() }));
vi.mock("../lib/adminPages", async () => {
  const actual = await vi.importActual<typeof import("../lib/adminPages")>("../lib/adminPages");
  return { ...actual, useUpdatePage: () => ({ mutateAsync: updateMutateAsync }) };
});

import { PageForm, type PageFormHandle, type PageFormProps } from "./PageForm";

function page(overrides: Partial<AdminPageRow> = {}): AdminPageRow {
  return {
    key: "contact",
    title: "Contact",
    bodyMarkdown: "Get in touch.",
    seoTitle: null,
    seoDescription: null,
    updatedAt: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

// useUnsavedChangesWarning calls useNavigate(), same reason
// ProductForm.test.tsx/PhotoSetForm.test.tsx wrap in a Router.
function renderForm(props: PageFormProps & { ref?: Ref<PageFormHandle> }) {
  const { ref, ...rest } = props;
  return render(
    <MemoryRouter>
      <PageForm ref={ref} {...rest} />
    </MemoryRouter>
  );
}

describe("PageForm", () => {
  it("shows the Body field for 'contact'", () => {
    renderForm({ page: page(), onClose: vi.fn() });
    expect(screen.getByLabelText("Body")).toBeInTheDocument();
  });

  it("hides the Body field for 'home-meta' — nothing reads it", () => {
    renderForm({ page: page({ key: "home-meta", title: "Home", bodyMarkdown: "" }), onClose: vi.fn() });
    expect(screen.queryByLabelText("Body")).not.toBeInTheDocument();
  });

  it("renders the existing body/SEO fields as defaults", () => {
    renderForm({
      page: page({ seoTitle: "Contact ALL LIFE", seoDescription: "Reach out about a belt." }),
      onClose: vi.fn(),
    });
    expect(screen.getByLabelText("Body")).toHaveValue("Get in touch.");
    expect(screen.getByLabelText("SEO title")).toHaveValue("Contact ALL LIFE");
    expect(screen.getByLabelText("SEO description")).toHaveValue("Reach out about a belt.");
  });

  it("renders the live markdown preview from the body field as typed", async () => {
    const user = userEvent.setup();
    renderForm({ page: page({ bodyMarkdown: "" }), onClose: vi.fn() });

    await user.type(screen.getByLabelText("Body"), "**Hello**");
    expect(document.querySelector("strong")).toHaveTextContent("Hello");
  });

  it("falls back to the page's own title in the SEO snippet when no SEO title is set", () => {
    renderForm({ page: page({ seoTitle: null }), onClose: vi.fn() });
    expect(screen.getByText("Contact")).toBeInTheDocument();
  });

  it("saves the entered values and closes", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderForm({ page: page(), onClose });

    await user.clear(screen.getByLabelText("SEO title"));
    await user.type(screen.getByLabelText("SEO title"), "Contact ALL LIFE");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(updateMutateAsync).toHaveBeenCalledWith({
      key: "contact",
      bodyMarkdown: "Get in touch.",
      seoTitle: "Contact ALL LIFE",
      seoDescription: null,
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("exposes confirmClose: blocks on an unsaved change, allows through when clean", async () => {
    const user = userEvent.setup();
    const ref: Ref<PageFormHandle> = { current: null };
    const confirmSpy = vi.spyOn(window, "confirm");

    renderForm({ ref, page: page(), onClose: vi.fn() });
    expect(ref.current?.confirmClose()).toBe(true);

    await user.type(screen.getByLabelText("SEO title"), "x");
    confirmSpy.mockReturnValueOnce(false);
    expect(ref.current?.confirmClose()).toBe(false);

    confirmSpy.mockRestore();
  });
});
