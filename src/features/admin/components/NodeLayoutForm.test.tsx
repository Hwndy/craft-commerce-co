import type { Ref } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import type { AdminLayoutNode } from "../lib/adminLayout";

const { updateMutateAsync } = vi.hoisted(() => ({ updateMutateAsync: vi.fn() }));
vi.mock("../lib/adminLayout", async () => {
  const actual = await vi.importActual<typeof import("../lib/adminLayout")>("../lib/adminLayout");
  return { ...actual, useUpdateLayoutNode: () => ({ mutateAsync: updateMutateAsync }) };
});

import { NodeLayoutForm, type NodeLayoutFormHandle, type NodeLayoutFormProps } from "./NodeLayoutForm";

function node(overrides: Partial<AdminLayoutNode> = {}): AdminLayoutNode {
  return {
    id: "00000000-0000-0000-0000-000000000500",
    region: "about",
    nodeType: "region-label",
    x: 10,
    y: 20,
    width: 100,
    height: 50,
    rotation: 0,
    layer: 0,
    published: false,
    ...overrides,
  };
}

// useUnsavedChangesWarning calls useNavigate(), same reason
// ProductForm.test.tsx/PageForm.test.tsx wrap in a Router.
function renderForm(props: NodeLayoutFormProps & { ref?: Ref<NodeLayoutFormHandle> }) {
  const { ref, ...rest } = props;
  return render(
    <MemoryRouter>
      <NodeLayoutForm ref={ref} {...rest} />
    </MemoryRouter>
  );
}

describe("NodeLayoutForm", () => {
  it("renders the node's own x/y/width/height/rotation/layer as defaults", () => {
    renderForm({ node: node({ x: 10, y: 20, width: 100, height: 50, rotation: 15, layer: 2 }), onClose: vi.fn() });

    expect(screen.getByLabelText("X")).toHaveValue(10);
    expect(screen.getByLabelText("Y")).toHaveValue(20);
    expect(screen.getByLabelText("Width")).toHaveValue(100);
    expect(screen.getByLabelText("Height")).toHaveValue(50);
    expect(screen.getByLabelText("Rotation (°)")).toHaveValue(15);
    expect(screen.getByLabelText("Layer")).toHaveValue(2);
  });

  it("rejects a non-positive width/height instead of saving", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderForm({ node: node(), onClose });

    await user.clear(screen.getByLabelText("Width"));
    await user.type(screen.getByLabelText("Width"), "0");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Width must be greater than zero")).toBeInTheDocument();
    expect(updateMutateAsync).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("rejects an empty X instead of silently saving 0 — found in review, CodeRabbit, PR #45", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderForm({ node: node(), onClose });

    await user.clear(screen.getByLabelText("X"));
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("X is required")).toBeInTheDocument();
    expect(updateMutateAsync).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("saves the entered values and closes", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderForm({ node: node(), onClose });

    await user.clear(screen.getByLabelText("X"));
    await user.type(screen.getByLabelText("X"), "123");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(updateMutateAsync).toHaveBeenCalledWith({
      id: "00000000-0000-0000-0000-000000000500",
      x: 123,
      y: 20,
      width: 100,
      height: 50,
      rotation: 0,
      layer: 0,
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("exposes confirmClose: blocks on an unsaved change, allows through when clean", async () => {
    const user = userEvent.setup();
    const ref: Ref<NodeLayoutFormHandle> = { current: null };
    const confirmSpy = vi.spyOn(window, "confirm");

    renderForm({ ref, node: node(), onClose: vi.fn() });
    expect(ref.current?.confirmClose()).toBe(true);

    await user.type(screen.getByLabelText("X"), "1");
    confirmSpy.mockReturnValueOnce(false);
    expect(ref.current?.confirmClose()).toBe(false);

    confirmSpy.mockRestore();
  });

  // Placed last — same reason ProductForm.test.tsx's own "disables while
  // submitting" tests are last there: it permanently swaps
  // updateMutateAsync's default (resolved) behaviour for a pending one,
  // which would otherwise leak into tests after it that rely on the
  // default.
  it("disables the numeric fields while the save request is in flight — found in review, CodeRabbit, PR #45", async () => {
    const user = userEvent.setup();
    let resolveSave!: () => void;
    updateMutateAsync.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveSave = resolve;
        })
    );
    renderForm({ node: node(), onClose: vi.fn() });

    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByLabelText("X")).toBeDisabled();

    resolveSave();
    await waitFor(() => expect(screen.getByLabelText("X")).not.toBeDisabled());
  });
});
