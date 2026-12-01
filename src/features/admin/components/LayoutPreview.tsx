import type { AdminLayoutNode } from "../lib/adminLayout";

export interface LayoutPreviewProps {
  nodes: AdminLayoutNode[];
  selectedId?: string | null;
}

const PADDING = 40;

function rotatedCorners(node: AdminLayoutNode): { x: number; y: number }[] {
  const cx = node.x + node.width / 2;
  const cy = node.y + node.height / 2;
  const angle = (node.rotation * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  return [
    { x: node.x, y: node.y },
    { x: node.x + node.width, y: node.y },
    { x: node.x + node.width, y: node.y + node.height },
    { x: node.x, y: node.y + node.height },
  ].map(({ x, y }) => ({
    x: cx + (x - cx) * cos - (y - cy) * sin,
    y: cy + (x - cx) * sin + (y - cy) * cos,
  }));
}

/**
 * T8's own "small read-only preview of the board" (FR-8.11) — a scaled
 * SVG minimap of one region's nodes, their rotation included. No
 * drag-and-drop here, by design (out of scope, docs/decisions.md D-13):
 * NodeLayoutForm's own numeric fields are the only way to move a node.
 *
 * aria-hidden: purely decorative next to the node list AdminLayout.tsx
 * renders alongside it, which already states every node's own
 * x/y/width/height/rotation/layer in accessible text — this preview adds
 * nothing a screen reader user doesn't already have.
 */
export function LayoutPreview({ nodes, selectedId }: LayoutPreviewProps) {
  if (nodes.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center rounded-md border border-dashed border-border text-sm text-muted-foreground">
        No nodes in this region yet.
      </div>
    );
  }

  const corners = nodes.map(rotatedCorners);
  const allPoints = corners.flat();
  const minX = Math.min(...allPoints.map((p) => p.x)) - PADDING;
  const minY = Math.min(...allPoints.map((p) => p.y)) - PADDING;
  const maxX = Math.max(...allPoints.map((p) => p.x)) + PADDING;
  const maxY = Math.max(...allPoints.map((p) => p.y)) + PADDING;
  const width = Math.max(maxX - minX, 1);
  const height = Math.max(maxY - minY, 1);

  return (
    <svg
      aria-hidden="true"
      viewBox={`${minX} ${minY} ${width} ${height}`}
      className="h-48 w-full rounded-md border border-border bg-muted/30"
      preserveAspectRatio="xMidYMid meet"
    >
      {nodes.map((node, index) => {
        const points = corners[index].map((p) => `${p.x},${p.y}`).join(" ");
        const isSelected = node.id === selectedId;
        return (
          <polygon
            key={node.id}
            points={points}
            className={isSelected ? "fill-primary/30 stroke-primary" : "fill-foreground/10 stroke-foreground/40"}
            strokeWidth={Math.max(width, height) / 300}
          />
        );
      })}
    </svg>
  );
}
