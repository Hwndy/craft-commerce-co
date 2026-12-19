import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/lib/supabase";

/**
 * Phase 4 T10 (docs/decisions.md D-103): "Publish changes". Inserting a row
 * into `site_publishes` (migration 0016) is the whole client side of it: a
 * Supabase Database Webhook on that insert calls the Vercel deploy hook
 * (docs/admin-setup.md §5), so the deploy hook URL never reaches the
 * browser. The newest row is also what "Last published" reads.
 */
export const ADMIN_LATEST_PUBLISH_QUERY_KEY = [
  "admin",
  "site-publishes",
  "latest",
] as const;

/** How long after a publish the admin shows "Site updating". Nothing in
 * the browser can see Vercel's own build status (that would need a Vercel
 * API token, which must never reach the client), so this is the brief's
 * own "within a few minutes" (Phase 4 acceptance D7) as a fixed window. */
export const SITE_UPDATING_WINDOW_MS = 5 * 60 * 1000;

/** Matches migration 0016's trigger message. */
const COOLDOWN_MARKER = "publish_cooldown";

export type PublishStatus =
  | { kind: "never" }
  | { kind: "updating"; publishedAt: Date }
  | { kind: "published"; publishedAt: Date };

/** Pure, so the window maths can be tested without a clock or a network. */
export function publishStatus(
  latestPublishedAt: string | null,
  now: Date,
): PublishStatus {
  if (!latestPublishedAt) return { kind: "never" };
  const publishedAt = new Date(latestPublishedAt);
  if (Number.isNaN(publishedAt.getTime())) return { kind: "never" };
  const age = now.getTime() - publishedAt.getTime();
  return age < SITE_UPDATING_WINDOW_MS
    ? { kind: "updating", publishedAt }
    : { kind: "published", publishedAt };
}

/** British English date and time, e.g. "19 Dec 2026, 07:30". `timeZone`
 * is only for tests; the admin shows the owner's own local time. */
export function formatPublishedAt(date: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  }).format(date);
}

/** A clear message for the toast, with the cooldown spelled out rather
 * than shown as a raw database error. */
export function publishErrorMessage(error: unknown): string {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error && "message" in error
        ? String((error as { message: unknown }).message)
        : "";
  if (message.includes(COOLDOWN_MARKER)) {
    return "The site was published less than a minute ago. Please try again in a moment.";
  }
  return "Couldn't publish your changes. Please try again.";
}

export async function fetchLatestPublishedAt(): Promise<string | null> {
  const { data, error } = await supabase
    .from("site_publishes")
    .select("requested_at")
    .order("requested_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data?.requested_at ?? null;
}

/** `requested_by`/`requested_at` are set by the database trigger, never by
 * the client, so the insert sends no values at all. */
export async function requestSitePublish(): Promise<string> {
  const { data, error } = await supabase
    .from("site_publishes")
    .insert({})
    .select("requested_at")
    .single();
  if (error) throw error;
  return data.requested_at;
}

export function useLatestPublish() {
  return useQuery({
    queryKey: ADMIN_LATEST_PUBLISH_QUERY_KEY,
    queryFn: fetchLatestPublishedAt,
  });
}

export function usePublishSite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: requestSitePublish,
    onSuccess: (requestedAt) => {
      queryClient.setQueryData(ADMIN_LATEST_PUBLISH_QUERY_KEY, requestedAt);
    },
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: ADMIN_LATEST_PUBLISH_QUERY_KEY,
      }),
  });
}
