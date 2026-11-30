import type { CSSProperties } from "react";

import { formatGbp } from "@/components/brand/ProductLabel";
import { siteMediaUrl } from "@/lib/storage";
import { cn } from "@/lib/utils";

import type { Product } from "./lib/queries";

const STATUS_LABEL: Record<Product["status"], string> = {
  available: "Available",
  made_to_order: "Made to order",
  sold: "Sold",
};

export interface WallProductCardProps {
  name: string;
  price: number;
  currency?: string;
  status: Product["status"];
  posterUrl?: string;
  onClick?: () => void;
  className?: string;
  style?: CSSProperties;
}

/**
 * Client-review concept (see docs/decisions.md): the client liked
 * ConceptProductPanel.tsx's card framing (a clean image, name, price) and
 * asked for that look back on the Shop's own wall, rather than as a
 * separate page — belts moved off the wall entirely under D-78 ("no belts
 * on the wall, only writing"), so this revives a wall-mounted item, in
 * the new style, using the same `shop-wall`/`shop-cream` tokens
 * PriceTagLabel's own dormant `layout="wall"` chip already used —
 * a cream card, not a solid-pink block, so a product photo still reads
 * clearly against the room's own pink paint rather than blending into it.
 * The border is white, not `shop-gold` (client feedback, docs/
 * decisions.md): a gold ring read as a distinctive, unwanted accent
 * colour against the pink wall; white is neutral against both the card
 * and the paint around it.
 */
export function WallProductCard({
  name,
  price,
  currency = "GBP",
  status,
  posterUrl,
  onClick,
  className,
  style,
}: WallProductCardProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={style}
      className={cn(
        "absolute flex flex-col overflow-hidden rounded-xl border-2 border-white bg-shop-cream text-left shadow-lg",
        onClick && "cursor-pointer transition-transform hover:-translate-y-1",
        className
      )}
    >
      <div className="h-[60%] w-full bg-shop-wall/40">
        {posterUrl ? (
          <div className="h-full w-full bg-cover bg-center" style={{ backgroundImage: `url(${posterUrl})` }} />
        ) : (
          <div className="h-full w-full bg-black/10" />
        )}
      </div>
      <div className="flex flex-1 flex-col justify-center gap-0.5 px-2.5 py-1.5">
        <strong className="truncate font-heading text-xs font-bold leading-tight text-shop-ink">{name}</strong>
        <div className="flex items-center justify-between gap-1">
          <span className="text-xs font-semibold text-shop-ink">{formatGbp(price, currency)}</span>
          <span
            className={cn(
              "rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide",
              status === "available" && "bg-shop-ink text-shop-gold",
              status === "made_to_order" && "border border-shop-ink bg-white text-shop-ink",
              status === "sold" && "border border-shop-ink/70 bg-shop-ink/10 text-shop-ink/70"
            )}
          >
            {STATUS_LABEL[status]}
          </span>
        </div>
      </div>
    </button>
  );
}

export function wallPosterUrl(product: Product): string | undefined {
  const path = product.poster?.renditions["640"];
  return path ? siteMediaUrl(path) : undefined;
}
