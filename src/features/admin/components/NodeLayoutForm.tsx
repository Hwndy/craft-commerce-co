import { zodResolver } from "@hookform/resolvers/zod";
import { forwardRef, useImperativeHandle } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { type AdminLayoutNode, useUpdateLayoutNode } from "../lib/adminLayout";
import { useUnsavedChangesWarning } from "../lib/useUnsavedChangesWarning";

const schema = z.object({
  x: z.coerce.number(),
  y: z.coerce.number(),
  width: z.coerce.number().positive("Width must be greater than zero"),
  height: z.coerce.number().positive("Height must be greater than zero"),
  rotation: z.coerce.number(),
  layer: z.coerce.number().int("Layer must be a whole number"),
});
type FormValues = z.infer<typeof schema>;

function toDefaults(node: AdminLayoutNode): FormValues {
  return { x: node.x, y: node.y, width: node.width, height: node.height, rotation: node.rotation, layer: node.layer };
}

export interface NodeLayoutFormHandle {
  /** Same contract as PageForm/ProductForm's own handle — true = the
   * caller may close/unmount this form now. */
  confirmClose: () => boolean;
}

export interface NodeLayoutFormProps {
  node: AdminLayoutNode;
  onClose: () => void;
}

/**
 * T8's own per-node numeric editor (FR-8.11) — x/y/width/height/rotation/
 * layer only; no node-type/ref fields here, since this screen is about
 * positioning an already-existing node, not creating or reclassifying
 * one (there's no "new node" flow at all — see AdminLayout.tsx's own
 * header comment on why these numbers have no live effect on Shop or
 * Collage today, docs/decisions.md D-96).
 */
export const NodeLayoutForm = forwardRef<NodeLayoutFormHandle, NodeLayoutFormProps>(function NodeLayoutForm(
  { node, onClose },
  ref
) {
  const updateNode = useUpdateLayoutNode(node.region);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: toDefaults(node),
  });

  const { confirmIfDirty } = useUnsavedChangesWarning(form.formState.isDirty);
  useImperativeHandle(ref, () => ({ confirmClose: confirmIfDirty }));

  async function onSubmit(values: FormValues) {
    await updateNode.mutateAsync({
      id: node.id,
      x: values.x,
      y: values.y,
      width: values.width,
      height: values.height,
      rotation: values.rotation,
      layer: values.layer,
    });
    onClose();
  }

  function handleClose() {
    if (confirmIfDirty()) onClose();
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="flex h-full flex-col">
      <div className="flex-1 space-y-4 overflow-y-auto p-1">
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1">
            <label htmlFor="node-x" className="text-sm font-medium">
              X
            </label>
            <Input id="node-x" type="number" step="any" {...form.register("x")} />
          </div>
          <div className="space-y-1">
            <label htmlFor="node-y" className="text-sm font-medium">
              Y
            </label>
            <Input id="node-y" type="number" step="any" {...form.register("y")} />
          </div>
          <div className="space-y-1">
            <label htmlFor="node-width" className="text-sm font-medium">
              Width
            </label>
            <Input id="node-width" type="number" step="any" {...form.register("width")} />
            {form.formState.errors.width && (
              <p className="text-sm text-destructive">{form.formState.errors.width.message}</p>
            )}
          </div>
          <div className="space-y-1">
            <label htmlFor="node-height" className="text-sm font-medium">
              Height
            </label>
            <Input id="node-height" type="number" step="any" {...form.register("height")} />
            {form.formState.errors.height && (
              <p className="text-sm text-destructive">{form.formState.errors.height.message}</p>
            )}
          </div>
          <div className="space-y-1">
            <label htmlFor="node-rotation" className="text-sm font-medium">
              Rotation (°)
            </label>
            <Input id="node-rotation" type="number" step="any" {...form.register("rotation")} />
          </div>
          <div className="space-y-1">
            <label htmlFor="node-layer" className="text-sm font-medium">
              Layer
            </label>
            <Input id="node-layer" type="number" step="1" {...form.register("layer")} />
            {form.formState.errors.layer && (
              <p className="text-sm text-destructive">{form.formState.errors.layer.message}</p>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-border p-4">
        <Button type="button" variant="pill-outline" onClick={handleClose}>
          Cancel
        </Button>
        <Button type="submit" variant="pill" disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
});
