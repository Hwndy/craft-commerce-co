import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useCameraStore } from "@/canvas/store";
import { env } from "@/lib/env";

const { fetchContactPage } = vi.hoisted(() => ({ fetchContactPage: vi.fn() }));
vi.mock("./lib/queries", () => ({ CONTACT_PAGE_QUERY_KEY: ["pages", "contact"], fetchContactPage }));

import { Contact } from "./Contact";

const CONTACT_INTRO = "Commissions, collaborations, press or a question about a belt.";

function renderContact() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <Contact centerX={0} centerY={2000} />
    </QueryClientProvider>
  );
}

describe("Contact", () => {
  // Contact.tsx sizes itself via useFittedPanelSize(760, 760), which
  // shrinks once the camera store's own viewport is narrower than that.
  // The geometry assertion below expects the panel at its own unshrunk
  // 760×760 max size, which only holds with the "viewport not known yet"
  // {0,0} case (useFittedPanelSize's own documented fallback) — not with
  // src/canvas/store.ts's now-real window.innerWidth/innerHeight default
  // (see that file's own comment for why it changed), which jsdom sets to
  // 1024×768 and would shrink this panel's height. Set explicitly here,
  // the same way useFittedPanelSize.test.tsx's own cases do, rather than
  // depending on whatever the store's module-level default happens to be.
  afterEach(() => {
    useCameraStore.setState({ viewport: { width: 0, height: 0 } });
    vi.clearAllMocks();
  });

  // The real intro is a `pages` row now (Phase 4 T7, docs/decisions.md
  // D-95) — fetchContactPage mocked above instead of a static import.
  it("shows the real intro copy from the pages table", async () => {
    fetchContactPage.mockResolvedValue(CONTACT_INTRO);
    renderContact();
    await waitFor(() => expect(screen.getByText(CONTACT_INTRO)).toBeInTheDocument());
  });

  it("renders **bold**/*italic*/link markdown in the body, not literal asterisks", async () => {
    fetchContactPage.mockResolvedValue("**Belts** made to *order*. [Shop](https://alllifeworks.com)");
    renderContact();

    await waitFor(() => expect(document.querySelector("strong")).toHaveTextContent("Belts"));
    expect(document.querySelector("em")).toHaveTextContent("order");
    expect(screen.getByRole("link", { name: "Shop" })).toHaveAttribute("href", "https://alllifeworks.com");
  });

  // docs/decisions.md D-71, client feedback: the address is now visible
  // link text, reversing D-53's earlier "name the purpose, not the
  // address" choice. The href still has to carry the real address for
  // mailto: to work either way.
  it("shows the real owner email as the link's own visible text", () => {
    fetchContactPage.mockResolvedValue(CONTACT_INTRO);
    renderContact();
    const link = screen.getByRole("link", { name: `Send us an email at ${env.VITE_OWNER_EMAIL}` });
    expect(link).toHaveAttribute("href", `mailto:${env.VITE_OWNER_EMAIL}`);
  });

  // No real social URLs have been supplied yet (docs/00-product-brief.md
  // §5) — rendered as visible-but-disabled, not a guessed/dead link
  // (docs/decisions.md D-53's own precedent).
  it("a social link with no owner-supplied URL yet is disabled, not a guessed or dead link", () => {
    fetchContactPage.mockResolvedValue(CONTACT_INTRO);
    renderContact();
    const button = screen.getByRole("button", { name: "Instagram (coming soon)" });
    expect(button).toBeDisabled();
  });

  it("renders as a canvas Region positioned around its centre", () => {
    fetchContactPage.mockResolvedValue(CONTACT_INTRO);
    useCameraStore.setState({ viewport: { width: 0, height: 0 } });
    const { container } = renderContact();
    const region = container.querySelector('[data-region-id="contact"]') as HTMLElement;
    expect(region).not.toBeNull();
    expect(region.style.left).toBe("-380px");
    expect(region.style.top).toBe("1620px");
  });
});
