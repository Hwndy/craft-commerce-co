import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";

import { AdminEditDrawer } from "./components/AdminEditDrawer";
import { LayoutPreview } from "./components/LayoutPreview";
import { NodeLayoutForm, type NodeLayoutFormHandle } from "./components/NodeLayoutForm";
import {
  useAutoLayoutRegion,
  useLayoutRegions,
  useRegionLayoutNodes,
  type AdminLayoutNode,
} from "./lib/adminLayout";

/** One drawer "session" per open — a fresh random token each time, same
 * pattern as AdminProducts.tsx's own `EditSession`. Found in review
 * (CodeRabbit, PR #45): without it, a node's slow-to-settle save could
 * close whatever *other* node's drawer the admin had since opened — see
 * the token check on NodeLayoutForm's own `onClose` below. */
interface EditSession {
  token: string;
  node: AdminLayoutNode;
}

/**
 * T8's real Layout admin (FR-8.11) — replaces AdminSectionPlaceholder.
 *
 * The numeric overrides and "Auto layout" button are real and atomic
 * (migration 0013), but as of this task none of today's real rendering
 * (Collage, Shop, ListRegion's own fallback) reads canvas_nodes'
 * x/y/width/height/rotation — docs/decisions.md D-96. This screen is
 * genuinely useful tooling for whichever future node type does read
 * them; it has no visible effect on the live site today.
 */
export default function AdminLayout() {
  const {
    data: regions,
    isLoading: regionsLoading,
    isError: regionsError,
    refetch: refetchRegions,
  } = useLayoutRegions();
  const [selectedRegionOverride, setSelectedRegionOverride] = useState<string | null>(null);
  const selectedRegion = selectedRegionOverride ?? regions?.[0] ?? null;

  const {
    data: nodes,
    isLoading: nodesLoading,
    isError: nodesError,
    refetch: refetchNodes,
  } = useRegionLayoutNodes(selectedRegion);
  const autoLayout = useAutoLayoutRegion();

  const [editing, setEditing] = useState<EditSession | null>(null);
  const formRef = useRef<NodeLayoutFormHandle>(null);

  function openEdit(node: AdminLayoutNode) {
    setEditing({ token: crypto.randomUUID(), node });
  }

  // Same "don't let the Sheet's own X/Escape/overlay-click skip the
  // unsaved-changes check" fix every other admin edit drawer already has.
  function requestClose() {
    if (formRef.current && !formRef.current.confirmClose()) return;
    setEditing(null);
  }

  function runAutoLayout() {
    if (!selectedRegion) return;
    autoLayout.mutate({ region: selectedRegion, nodes: nodes ?? [] });
  }

  return (
    <main className="p-6">
      <h1 className="mb-4 text-2xl font-heading">Layout</h1>

      {regionsError ? (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <p className="text-destructive">Couldn't load regions.</p>
          <Button type="button" variant="pill-outline" size="sm" className="mt-2" onClick={() => refetchRegions()}>
            Try again
          </Button>
        </div>
      ) : regionsLoading ? (
        <Skeleton className="h-10 w-48" />
      ) : (regions ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No regions have any layout nodes yet.</p>
      ) : (
        <>
          <div className="mb-4 max-w-xs">
            <Select value={selectedRegion ?? undefined} onValueChange={setSelectedRegionOverride}>
              <SelectTrigger aria-label="Region">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(regions ?? []).map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {nodesError ? (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 p-4 text-sm">
              <p className="text-destructive">Couldn't load this region's nodes.</p>
              <Button type="button" variant="pill-outline" size="sm" className="mt-2" onClick={() => refetchNodes()}>
                Try again
              </Button>
            </div>
          ) : nodesLoading ? (
            <Skeleton className="h-48 w-full" />
          ) : (
            <>
              <LayoutPreview nodes={nodes ?? []} selectedId={editing?.node.id ?? null} />

              <div className="my-4 flex items-center justify-between">
                <p className="text-sm text-muted-foreground">
                  {(nodes ?? []).length} node{(nodes ?? []).length === 1 ? "" : "s"}
                </p>
                <Button
                  type="button"
                  variant="pill-outline"
                  size="sm"
                  disabled={(nodes ?? []).length === 0 || autoLayout.isPending}
                  onClick={runAutoLayout}
                >
                  {autoLayout.isPending ? "Laying out…" : "Auto layout"}
                </Button>
              </div>

              <div className="space-y-2">
                {(nodes ?? []).map((node) => (
                  <button
                    key={node.id}
                    type="button"
                    onClick={() => openEdit(node)}
                    className="w-full rounded-md border border-border p-3 text-left text-sm hover:bg-accent"
                  >
                    <span className="font-medium">{node.nodeType}</span>
                    <span className="ml-2 text-muted-foreground">
                      x {node.x}, y {node.y}, layer {node.layer}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )}

      <AdminEditDrawer
        open={editing !== null}
        onOpenChange={(open) => !open && requestClose()}
        title={editing?.node.nodeType ?? ""}
      >
        {editing !== null && (
          <NodeLayoutForm
            ref={formRef}
            key={editing.token}
            node={editing.node}
            onClose={() => setEditing((current) => (current?.token === editing.token ? null : current))}
          />
        )}
      </AdminEditDrawer>
    </main>
  );
}
