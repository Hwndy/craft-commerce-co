import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/lib/supabase";
import type { Database } from "@/lib/database.types";

import { useOptimisticMutation } from "./useOptimisticMutation";

export const ADMIN_ENQUIRIES_QUERY_KEY = ["admin", "enquiries"] as const;

export interface AdminEnquiryRow {
  id: string;
  productId: string | null;
  productName: string | null;
  productSlug: string | null;
  name: string;
  email: string;
  message: string;
  status: string;
  isRead: boolean;
  createdAt: string;
}

// `product_id` is a real FK to `products.id` (unlike T5's canvas_nodes.
// ref_id, which is a polymorphic uuid with no DB-level link) — so the
// product's name/slug come from a genuine PostgREST embedded-resource
// select, not a second round trip.
type EnquiryWithProduct = Database["public"]["Tables"]["enquiries"]["Row"] & {
  products: Pick<Database["public"]["Tables"]["products"]["Row"], "name" | "slug"> | null;
};

function mapRow(row: EnquiryWithProduct): AdminEnquiryRow {
  return {
    id: row.id,
    productId: row.product_id,
    productName: row.products?.name ?? null,
    productSlug: row.products?.slug ?? null,
    name: row.name,
    email: row.email,
    message: row.message,
    status: row.status,
    isRead: row.is_read,
    createdAt: row.created_at,
  };
}

/** Every enquiry — admin RLS (0003) already grants select of the whole
 * table; there's no "published" concept to filter by here, unlike
 * products/photo_sets. Newest first: an inbox's own natural order, not
 * the manual sort_order T5/T6's catalogues use (enquiries aren't
 * reordered by the admin). */
export function useAdminEnquiries() {
  return useQuery({
    queryKey: ADMIN_ENQUIRIES_QUERY_KEY,
    queryFn: async (): Promise<AdminEnquiryRow[]> => {
      const { data, error } = await supabase
        .from("enquiries")
        .select("*, products(name, slug)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []).map(mapRow);
    },
  });
}

function updateCacheFor(id: string, patch: Partial<AdminEnquiryRow>) {
  return (previous: AdminEnquiryRow[] | undefined) =>
    (previous ?? []).map((item) => (item.id === id ? { ...item, ...patch } : item));
}

export interface UpdateEnquiryStatusVariables {
  id: string;
  status: string;
}

/** A single update — enquiries has no second table to keep in sync, so
 * this is already atomic without an RPC (same reasoning as T6's
 * useUpdatePhotoSet). Separate from useToggleEnquiryRead below so the two
 * controls that trigger them (the status Select, the read/unread button)
 * don't race each other's optimistic cache writes if clicked in quick
 * succession on the same row. */
export function useUpdateEnquiryStatus() {
  return useOptimisticMutation<void, UpdateEnquiryStatusVariables, AdminEnquiryRow[]>({
    queryKey: ADMIN_ENQUIRIES_QUERY_KEY,
    mutationFn: async ({ id, status }) => {
      const { error } = await supabase.from("enquiries").update({ status }).eq("id", id);
      if (error) throw error;
    },
    updateCache: (previous, { id, status }) => updateCacheFor(id, { status })(previous),
    errorMessage: () => "Couldn't update the status — please try again.",
  });
}

export interface ToggleEnquiryReadVariables {
  id: string;
  isRead: boolean;
}

export function useToggleEnquiryRead() {
  return useOptimisticMutation<void, ToggleEnquiryReadVariables, AdminEnquiryRow[]>({
    queryKey: ADMIN_ENQUIRIES_QUERY_KEY,
    mutationFn: async ({ id, isRead }) => {
      const { error } = await supabase.from("enquiries").update({ is_read: isRead }).eq("id", id);
      if (error) throw error;
    },
    updateCache: (previous, { id, isRead }) => updateCacheFor(id, { isRead })(previous),
    errorMessage: () => "Couldn't update that — please try again.",
  });
}

function csvField(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

/** Pure and unit-tested directly, same precedent as slugify()/
 * reorderSwap() — everything else in this module touches Supabase and
 * isn't tested directly. Every field is quoted (not just the ones that
 * currently need it): `message` is free text up to 4000 chars and can
 * contain commas, quotes or newlines at any time. */
export function enquiriesToCsv(rows: AdminEnquiryRow[]): string {
  const header = ["Date", "Name", "Email", "Product", "Status", "Read", "Message"];
  const lines = rows.map((row) =>
    [
      new Date(row.createdAt).toISOString(),
      row.name,
      row.email,
      row.productName ?? "",
      row.status,
      row.isRead ? "Yes" : "No",
      row.message,
    ]
      .map(csvField)
      .join(",")
  );
  return [header.map(csvField).join(","), ...lines].join("\r\n");
}

/** Triggers a browser download of in-memory text — not unit-tested
 * itself (it only calls DOM APIs; same "don't test the Supabase-calling
 * code directly" precedent applied to browser-API-calling code instead).
 * A Blob + temporary anchor, same approach as any client-only CSV export
 * with no server round trip — no new dependency. */
export function downloadCsv(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
