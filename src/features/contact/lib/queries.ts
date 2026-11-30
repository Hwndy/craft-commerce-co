import { supabase } from "@/lib/supabase";

export const CONTACT_PAGE_QUERY_KEY = ["pages", "contact"] as const;

/**
 * T7 (FR-7.4): Contact.tsx's own intro text, now a real `pages` row
 * instead of src/content/contact.ts's static `contactIntro` (docs/
 * decisions.md D-95). `public.pages` has no published flag — every row
 * is always-on content (migration 0005's own RLS comment) — so this is a
 * plain, unfiltered fetch by key, same shape fetchPublishedFilm's own
 * single-row query already uses elsewhere in this project.
 */
export async function fetchContactPage(): Promise<string> {
  const { data, error } = await supabase.from("pages").select("body_markdown").eq("key", "contact").maybeSingle();
  if (error) throw error;
  return data?.body_markdown ?? "";
}
