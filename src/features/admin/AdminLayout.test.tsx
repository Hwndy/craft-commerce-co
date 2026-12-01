import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Ref } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AdminLayoutNode } from "./lib/adminLayout";

const { useLayoutRegionsMock, useRegionLayoutNodesMock, useAutoLayoutRegionMock } = vi.hoisted(() => ({
  useLayoutRegionsMock: vi.fn(),
  useRegionLayoutNodesMock: vi.fn(),
  useAutoLayoutRegionMock: vi.fn(),
}));
vi.mock("./lib/adminLayout", () => ({
  useLayoutRegions: useLayoutRegionsMock,
  useRegionLayoutNodes: useRegionLayoutNodesMock,
  useAutoLayoutRegion: useAutoLayoutRegionMock,
}));

const { nodeLayoutFormPropsSpy } = vi.hoisted(() => ({ nodeLayoutFormPropsSpy: vi.fn() }));
vi.mock("./components/NodeLayoutForm", async () => {
  const { forwardRef, useImperativeHandle } = await import("react");
  return {
    // Same stubbing approach AdminPages.test.tsx uses for PageForm — these
    // tests are about the region/node-list/drawer wiring, not the form's
    // own fields (that's NodeLayoutForm.test.tsx's job).
    NodeLayoutForm: forwardRef(function NodeLayoutFormStub(
      props: { node: AdminLayoutNode; onClose: () => void },
      ref: Ref<{ confirmClose: () => boolean }>
    ) {
      nodeLayoutFormPropsSpy(props);
      useImperativeHandle(ref, () => ({ confirmClose: () => true }));
      return (
        <div data-testid="node-layout-form">
          <span>Form for: {props.node.nodeType}</span>
          <button type="button" onClick={props.onClose}>
            Simulate close
          </button>
        </div>
      );
    }),
  };
});

import AdminLayout from "./AdminLayout";

function node(overrides: Partial<AdminLayoutNode> = {}): AdminLayoutNode {
  return {
    id: "00000000-0000-0000-0000-000000000500",
    region: "about",
    nodeType: "region-label",
    x: 1,
    y: 2,
    width: 100,
    height: 50,
    rotation: 0,
    layer: 0,
    published: false,
    ...overrides,
  };
}

function mockRegions(data: string[], extra: Partial<{ isLoading: boolean; isError: boolean; refetch: () => void }> = {}) {
  useLayoutRegionsMock.mockReturnValue({ data, isLoading: false, isError: false, refetch: vi.fn(), ...extra });
}

function mockNodes(data: AdminLayoutNode[], extra: Partial<{ isLoading: boolean; isError: boolean; refetch: () => void }> = {}) {
  useRegionLayoutNodesMock.mockReturnValue({ data, isLoading: false, isError: false, refetch: vi.fn(), ...extra });
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("AdminLayout", () => {
  it("renders the region select and one row per node in the first region", () => {
    mockRegions(["about", "home"]);
    mockNodes([node({ id: "n1", x: 1, y: 2, layer: 0 }), node({ id: "n2", x: 3, y: 4, layer: 1 })]);
    useAutoLayoutRegionMock.mockReturnValue({ mutate: vi.fn(), isPending: false });

    render(<AdminLayout />);

    expect(screen.getByRole("combobox", { name: "Region" })).toHaveTextContent("about");
    expect(screen.getByText(/x 1, y 2, layer 0/)).toBeInTheDocument();
    expect(screen.getByText(/x 3, y 4, layer 1/)).toBeInTheDocument();
  });

  it("shows a retry state when regions fail to load, not the select", async () => {
    const user = userEvent.setup();
    const refetch = vi.fn();
    mockRegions([], { isError: true, refetch });
    useAutoLayoutRegionMock.mockReturnValue({ mutate: vi.fn(), isPending: false });

    render(<AdminLayout />);
    expect(screen.getByText("Couldn't load regions.")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalled();
  });

  it("shows a retry state when the selected region's nodes fail to load", () => {
    mockRegions(["about"]);
    mockNodes([], { isError: true });
    useAutoLayoutRegionMock.mockReturnValue({ mutate: vi.fn(), isPending: false });

    render(<AdminLayout />);
    expect(screen.getByText("Couldn't load this region's nodes.")).toBeInTheDocument();
  });

  it("shows an empty state when no region has any layout nodes", () => {
    mockRegions([]);
    useAutoLayoutRegionMock.mockReturnValue({ mutate: vi.fn(), isPending: false });

    render(<AdminLayout />);
    expect(screen.getByText("No regions have any layout nodes yet.")).toBeInTheDocument();
  });

  it("disables Auto layout when the region has no nodes", () => {
    mockRegions(["about"]);
    mockNodes([]);
    useAutoLayoutRegionMock.mockReturnValue({ mutate: vi.fn(), isPending: false });

    render(<AdminLayout />);
    expect(screen.getByRole("button", { name: "Auto layout" })).toBeDisabled();
  });

  it("calls the Auto layout mutation with the region's current nodes", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    const nodes = [node({ id: "n1" }), node({ id: "n2" })];
    mockRegions(["about"]);
    mockNodes(nodes);
    useAutoLayoutRegionMock.mockReturnValue({ mutate, isPending: false });

    render(<AdminLayout />);
    await user.click(screen.getByRole("button", { name: "Auto layout" }));
    expect(mutate).toHaveBeenCalledWith({ region: "about", nodes });
  });

  it("opens the drawer with the clicked node's own form", async () => {
    const user = userEvent.setup();
    mockRegions(["about"]);
    mockNodes([node({ id: "n1", nodeType: "region-label" })]);
    useAutoLayoutRegionMock.mockReturnValue({ mutate: vi.fn(), isPending: false });

    render(<AdminLayout />);
    await user.click(screen.getByRole("button", { name: /region-label/ }));

    expect(screen.getByTestId("node-layout-form")).toHaveTextContent("Form for: region-label");
    expect(nodeLayoutFormPropsSpy).toHaveBeenCalledWith(expect.objectContaining({ node: expect.objectContaining({ id: "n1" }) }));
  });

  it("closes the drawer when the form calls onClose", async () => {
    const user = userEvent.setup();
    mockRegions(["about"]);
    mockNodes([node({ id: "n1" })]);
    useAutoLayoutRegionMock.mockReturnValue({ mutate: vi.fn(), isPending: false });

    render(<AdminLayout />);
    await user.click(screen.getByRole("button", { name: /region-label/ }));
    expect(screen.getByTestId("node-layout-form")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Simulate close" }));
    expect(screen.queryByTestId("node-layout-form")).not.toBeInTheDocument();
  });

  // Found in review (CodeRabbit, PR #45) — same race AdminProducts.test.tsx
  // already guards against: a node's own save/delete request isn't
  // cancelled just because the admin closed its drawer and opened a
  // different node's instead, so the callback that first drawer's
  // NodeLayoutForm instance was given can still fire well after a
  // different node's drawer is already open.
  it("doesn't let a stale onClose from a since-abandoned node close whatever drawer is open now", async () => {
    const user = userEvent.setup();
    mockRegions(["about"]);
    mockNodes([node({ id: "n1", nodeType: "label-a" }), node({ id: "n2", nodeType: "label-b" })]);
    useAutoLayoutRegionMock.mockReturnValue({ mutate: vi.fn(), isPending: false });

    render(<AdminLayout />);

    await user.click(screen.getByRole("button", { name: /label-a/ }));
    const staleOnClose = nodeLayoutFormPropsSpy.mock.calls.at(-1)![0].onClose as () => void;

    // Dismiss label-a's drawer via the Sheet's own close control (not the
    // stub's "Simulate close", which would fire the real onClose) and
    // open label-b instead — Radix's Sheet hides the background list
    // from the accessibility tree while open, so label-b's row has to be
    // clicked after this one closes.
    await user.click(screen.getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: /label-b/ }));
    expect(nodeLayoutFormPropsSpy).toHaveBeenLastCalledWith(expect.objectContaining({ node: expect.objectContaining({ id: "n2" }) }));

    // label-a's save finally settles and calls the onClose it was given —
    // this must not touch label-b's still-open drawer.
    staleOnClose();
    expect(screen.getByTestId("node-layout-form")).toBeInTheDocument();
    expect(nodeLayoutFormPropsSpy).toHaveBeenLastCalledWith(expect.objectContaining({ node: expect.objectContaining({ id: "n2" }) }));
  });
});
