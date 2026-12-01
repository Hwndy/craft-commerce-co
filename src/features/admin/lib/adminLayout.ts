import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { phyllotaxisAutoLayout } from "@/canvas/autoLayout";
import { supabase } from "@/lib/supabase";
import type { Database } from "@/lib/database.types";

import { useOptimisticMutation } from "./useOptimisticMutation";

export const ADMIN_LAYOUT_REGIONS_QUERY_KEY = ["admin", "layout", "regions"] as const;
export const ADMIN_LAYOUT_NODES_QUERY_KEY = (region: string) => ["admin", "layout", "nodes", region] as const;

export interface AdminLayoutNode {
  id: string;
  region: string;
  nodeType: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  layer: number;
  published: boolean;
}

type NodeRow = Database["public"]["Tables"]["canvas_nodes"]["Row"];

function mapRow(row: NodeRow): AdminLayoutNode {
  return {
    id: row.id,
    region: row.region,
    nodeType: row.node_type,
    x: row.x,
    y: row.y,
    width: row.width,
    height: row.height,
    rotation: row.rotation,
    layer: row.layer,
    published: row.published,
  };
}

/**
 * Every region that actually has at least one `canvas_nodes` row —
 * derived from the real data, not hardcoded from `viewpoints` (which
 * also lists `landing`/`gallery`, neither of which has ever had a node:
 * both are hand-built, not generic-node-driven — supabase/seed.sql's own
 * comment). No native `select distinct` in supabase-js's query builder;
 * dozens of regions at most, ever, so a plain `select` + client-side
 * `Set` is simpler than a dedicated view or RPC for this.
 */
export function useLayoutRegions() {
  return useQuery({
    queryKey: ADMIN_LAYOUT_REGIONS_QUERY_KEY,
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await supabase.from("canvas_nodes").select("region").order("region");
      if (error) throw error;
      return Array.from(new Set((data ?? []).map((row) => row.region)));
    },
  });
}

/**
 * Every node in one region, published or not — unlike the public
 * src/features/list/lib/useRegionNodes.ts (which filters to `published`
 * and exposes only id/nodeType/refTable/refId), the admin needs to see
 * and edit everything, including the full geometry.
 */
export function useRegionLayoutNodes(region: string | null) {
  return useQuery({
    queryKey: ADMIN_LAYOUT_NODES_QUERY_KEY(region ?? ""),
    enabled: region !== null,
    queryFn: async (): Promise<AdminLayoutNode[]> => {
      const { data, error } = await supabase
        .from("canvas_nodes")
        .select("*")
        .eq("region", region as string)
        .order("layer")
        .order("id");
      if (error) throw error;
      return (data ?? []).map(mapRow);
    },
  });
}

export interface UpdateLayoutNodeInput {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  layer: number;
}

/** `region` picks which cached node list this optimistically updates —
 * the caller passes whichever region's list is currently on screen (the
 * admin only ever edits one region's nodes at a time). */
export function useUpdateLayoutNode(region: string) {
  return useOptimisticMutation<AdminLayoutNode, UpdateLayoutNodeInput, AdminLayoutNode[]>({
    queryKey: ADMIN_LAYOUT_NODES_QUERY_KEY(region),
    mutationFn: async (input) => {
      const { data, error } = await supabase
        .from("canvas_nodes")
        .update({
          x: input.x,
          y: input.y,
          width: input.width,
          height: input.height,
          rotation: input.rotation,
          layer: input.layer,
        })
        .eq("id", input.id)
        .select()
        .single();
      if (error) throw error;
      return mapRow(data);
    },
    updateCache: (previous, variables) =>
      (previous ?? []).map((item) =>
        item.id === variables.id
          ? {
              ...item,
              x: variables.x,
              y: variables.y,
              width: variables.width,
              height: variables.height,
              rotation: variables.rotation,
              layer: variables.layer,
            }
          : item
      ),
    errorMessage: () => "Couldn't save this node — please try again.",
  });
}

export interface AutoLayoutRegionInput {
  region: string;
  nodes: AdminLayoutNode[];
}

/**
 * Regenerates every node's own x/y/rotation in one region via the
 * migration 0013 `auto_layout_region` RPC (one statement, all or
 * nothing — see that migration's own comment) — width/height are each
 * node's own, untouched. Centres the new spiral on the average of the
 * region's own current node centres, so "Auto layout" re-arranges around
 * roughly where the region already sits rather than always recentring on
 * world (0, 0).
 *
 * `region` travels in the mutation's own variables rather than as a hook
 * parameter closed over at call time — found in review (CodeRabbit,
 * PR #45): `AdminLayout.tsx` re-renders with a new `region` whenever the
 * admin switches the region selector, and TanStack Query swaps a
 * still-pending mutation's callbacks for the new render's closure, so a
 * hook-parameter `region` could have the RPC write into the right region
 * while `onSuccess` reconciled the *new*, unrelated region's cache
 * instead. Reading `region` from `variables` (fixed at the `mutate()`
 * call that started this request) keeps it tied to the request it
 * actually came from.
 *
 * `onSuccess` invalidates and refetches rather than writing the
 * submitted node snapshot back into the cache — also found in review: a
 * node's own width/height can change (via `NodeLayoutForm`, open at the
 * same time) while this request is in flight, and writing the
 * pre-request snapshot back would silently discard that edit from the
 * cache even though the database itself still has it right.
 */
export function useAutoLayoutRegion() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ nodes }: AutoLayoutRegionInput): Promise<void> => {
      if (nodes.length === 0) return;

      const centerX = nodes.reduce((sum, n) => sum + n.x + n.width / 2, 0) / nodes.length;
      const centerY = nodes.reduce((sum, n) => sum + n.y + n.height / 2, 0) / nodes.length;
      const positions = phyllotaxisAutoLayout(nodes, { centerX, centerY });

      const { error } = await supabase.rpc("auto_layout_region", {
        p_ids: positions.map((p) => p.id),
        p_xs: positions.map((p) => p.x),
        p_ys: positions.map((p) => p.y),
        p_rotations: positions.map((p) => p.rotation),
      });
      if (error) throw error;
    },
    onSuccess: (_data, { region }) => {
      // Returning this (not just calling it) matters: TanStack Query
      // keeps `isPending` true until whatever onSuccess/onError returns
      // settles — found in review (CodeRabbit, PR #45) for the onError
      // case below, and the same gap applies here, letting "Auto layout"
      // go clickable again before the refetch it just kicked off lands.
      return queryClient.invalidateQueries({ queryKey: ADMIN_LAYOUT_NODES_QUERY_KEY(region) });
    },
    onError: (_error, { region }) => {
      toast("Couldn't lay out this region — please try again.");
      // A stale id is the one failure a retry can't fix on its own —
      // the node list still holds the id that no longer matched, so
      // trying again sends the exact same batch and fails the exact
      // same way. Refetching here means the next attempt starts from a
      // current list regardless of why this one failed.
      return queryClient.invalidateQueries({ queryKey: ADMIN_LAYOUT_NODES_QUERY_KEY(region) });
    },
  });
}
