import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/lib/supabase";
import type { Database } from "@/lib/database.types";

import { useOptimisticMutation } from "./useOptimisticMutation";

export const ADMIN_PAGES_QUERY_KEY = ["admin", "pages"] as const;

/**
 * Migration 0007_delete_about_region removed the About region entirely
 * (client feedback, docs/decisions.md D-71) — only these two keys are
 * real any more (D-95), unlike the three `public.pages.key`'s own column
 * comment still lists. Typed as a union, not a bare `string`, so a typo'd
 * key is a compile error, not a silent no-op update.
 */
export type PageKey = "contact" | "home-meta";

export interface AdminPageRow {
  key: PageKey;
  title: string;
  bodyMarkdown: string;
  seoTitle: string | null;
  seoDescription: string | null;
  updatedAt: string;
}

type PageRow = Database["public"]["Tables"]["pages"]["Row"];

function mapRow(row: PageRow): AdminPageRow {
  return {
    key: row.key as PageKey,
    title: row.title,
    bodyMarkdown: row.body_markdown,
    seoTitle: row.seo_title,
    seoDescription: row.seo_description,
    updatedAt: row.updated_at,
  };
}

/**
 * Both real pages, always — there's no search/pagination concept for a
 * fixed two-row set (AdminPages.tsx renders them as two fixed cards, not
 * through AdminList). Ordered by key so "contact" always sorts before
 * "home-meta", not whatever order Postgres happens to return.
 */
export function useAdminPages() {
  return useQuery({
    queryKey: ADMIN_PAGES_QUERY_KEY,
    queryFn: async (): Promise<AdminPageRow[]> => {
      const { data, error } = await supabase.from("pages").select("*").order("key");
      if (error) throw error;
      return (data ?? []).map(mapRow);
    },
  });
}

export interface UpdatePageInput {
  key: PageKey;
  bodyMarkdown: string;
  seoTitle: string | null;
  seoDescription: string | null;
}

/** No `published`/status concept here (unlike products/photos) — a page
 * row is always live the instant it's saved, same as the table's own RLS
 * comment says ("no published flag — always-on content", migration
 * 0005). */
export function useUpdatePage() {
  return useOptimisticMutation<AdminPageRow, UpdatePageInput, AdminPageRow[]>({
    queryKey: ADMIN_PAGES_QUERY_KEY,
    mutationFn: async (input) => {
      const { data, error } = await supabase
        .from("pages")
        .update({
          body_markdown: input.bodyMarkdown,
          seo_title: input.seoTitle,
          seo_description: input.seoDescription,
        })
        .eq("key", input.key)
        .select()
        .single();
      if (error) throw error;
      return mapRow(data);
    },
    updateCache: (previous, variables) =>
      (previous ?? []).map((item) =>
        item.key === variables.key
          ? {
              ...item,
              bodyMarkdown: variables.bodyMarkdown,
              seoTitle: variables.seoTitle,
              seoDescription: variables.seoDescription,
            }
          : item
      ),
    errorMessage: () => "Couldn't save this page — please try again.",
  });
}
