import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import { AdminEditDrawer } from "./components/AdminEditDrawer";
import { AdminList } from "./components/AdminList";
import { EnquiryDetail, STATUS_OPTIONS } from "./components/EnquiryDetail";
import {
  downloadCsv,
  enquiriesToCsv,
  useAdminEnquiries,
  useToggleEnquiryRead,
  useUpdateEnquiryStatus,
  type AdminEnquiryRow,
} from "./lib/adminEnquiries";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/**
 * T9's real Enquiries admin (FR-7.5) — replaces AdminSectionPlaceholder.
 * Read-only data from the admin's own point of view: nothing here is
 * authored (name/email/message come from the visitor via submit-enquiry,
 * T5 Phase 3), so there's no create/delete, no drawer-based form and no
 * unsaved-changes guard — status and read/unread are each one immediate
 * mutation, not a staged edit. The detail drawer (EnquiryDetail) exists
 * only to show the full message without truncating the list row.
 */
export default function AdminEnquiries() {
  const { data: enquiries, isLoading, isError, refetch } = useAdminEnquiries();
  const updateStatus = useUpdateEnquiryStatus();
  const toggleRead = useToggleEnquiryRead();
  // An id, not a captured row snapshot — EnquiryDetail below always reads
  // the live row out of `enquiries` by this id, so a status/read change
  // made from inside the drawer (or from the list row behind it) shows up
  // immediately without this component also having to patch a second,
  // separately-held copy of the same data in step with the real cache.
  const [viewingId, setViewingId] = useState<string | null>(null);
  const viewing = (enquiries ?? []).find((enquiry) => enquiry.id === viewingId) ?? null;

  // Which enquiry ids currently have a write in flight for each control —
  // found in review (Greptile, PR #48): the optimistic cache update makes
  // the list look instantly up to date, so nothing stopped a second click
  // on the same row (Mark read, then Mark unread) before the first
  // request settled; whichever of the two happened to reach the database
  // last won, not whichever the admin clicked last. Both controls below
  // (list row and the detail drawer) disable for a row while its own id
  // is in one of these sets, so a second click can only start once the
  // first write has actually finished.
  const [pendingReadIds, setPendingReadIds] = useState<ReadonlySet<string>>(new Set());
  const [pendingStatusIds, setPendingStatusIds] = useState<ReadonlySet<string>>(new Set());

  function addPending(setPending: typeof setPendingReadIds, id: string) {
    setPending((previous) => new Set(previous).add(id));
  }

  function removePending(setPending: typeof setPendingReadIds, id: string) {
    setPending((previous) => {
      const next = new Set(previous);
      next.delete(id);
      return next;
    });
  }

  // mutateAsync(), not mutate() with a per-call onSettled — found in
  // review (Greptile, PR #48): TanStack Query's mutate() stores per-call
  // options on the single shared mutation observer, so calling it again
  // for a *different* row before the first settles overwrites that
  // first call's own onSettled, which then never fires — the first
  // row's control stayed disabled forever (until a full page remount),
  // the opposite problem from the one this pending-set was added to fix.
  // mutateAsync()'s own returned promise is scoped to that one call, so
  // this try/finally always runs for the right id regardless of what
  // else is in flight on the same hook instance. The catch exists only
  // so the already-handled rejection (useOptimisticMutation's own
  // onError already showed a toast and rolled back) doesn't also surface
  // as an unhandled promise rejection.
  async function toggleReadFor(id: string, isRead: boolean) {
    addPending(setPendingReadIds, id);
    try {
      await toggleRead.mutateAsync({ id, isRead });
    } catch {
      // handled above
    } finally {
      removePending(setPendingReadIds, id);
    }
  }

  async function updateStatusFor(id: string, status: string) {
    addPending(setPendingStatusIds, id);
    try {
      await updateStatus.mutateAsync({ id, status });
    } catch {
      // handled above
    } finally {
      removePending(setPendingStatusIds, id);
    }
  }

  const unreadCount = (enquiries ?? []).filter((enquiry) => !enquiry.isRead).length;

  function exportCsv() {
    downloadCsv("enquiries.csv", enquiriesToCsv(enquiries ?? []));
  }

  return (
    <main className="p-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-heading">Enquiries</h1>
          {unreadCount > 0 && <p className="text-sm text-muted-foreground">{unreadCount} unread</p>}
        </div>
        <Button
          type="button"
          variant="pill-outline"
          onClick={exportCsv}
          // Also disabled while any row has a write in flight (found in
          // review, CodeRabbit, PR #48): the exported file is a point-in-
          // time snapshot the owner can keep or share, not the live
          // inbox — it must not capture an optimistic value that the
          // write behind it might still roll back. The cache rollback and
          // refetch repair the inbox itself, but not a CSV already handed
          // to the owner.
          disabled={!enquiries || enquiries.length === 0 || pendingReadIds.size > 0 || pendingStatusIds.size > 0}
        >
          Export CSV
        </Button>
      </div>

      {isError ? (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <p className="text-destructive">Couldn't load enquiries.</p>
          <Button type="button" variant="pill-outline" size="sm" className="mt-2" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <AdminList<AdminEnquiryRow>
          items={enquiries ?? []}
          isLoading={isLoading}
          searchPlaceholder="Search enquiries…"
          getSearchText={(enquiry) => `${enquiry.name} ${enquiry.email} ${enquiry.message} ${enquiry.productName ?? ""}`}
          getKey={(enquiry) => enquiry.id}
          emptyState={(search) => (
            <p className="text-sm text-muted-foreground">
              {search ? "No enquiries match your search." : "No enquiries yet."}
            </p>
          )}
          renderItem={(enquiry) => (
            <div className="flex items-start justify-between gap-3 rounded-md border border-border p-3">
              {/* No `onItemClick` on AdminList here — it wraps renderItem's
                  whole output in one <button>, which would nest the status
                  Select/read-toggle below inside it (same invalid-HTML trap
                  T5's AdminProducts.tsx already avoided). The product link
                  is a sibling `<a>` for the same reason — it can't live
                  inside this button either (interactive content can't
                  nest), so it sits just below, not inlined with the rest
                  of the row's own text. */}
              <div className="min-w-0 flex-1">
                <button type="button" className="w-full text-left" onClick={() => setViewingId(enquiry.id)}>
                  <div className="flex items-center gap-2">
                    {/* Not colour alone: an explicit dot plus bold text for
                        an unread row, so the state doesn't rely on colour
                        perception (AGENTS.md §6, WCAG 2.2 AA). */}
                    {!enquiry.isRead && (
                      <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                    )}
                    <p className={enquiry.isRead ? "truncate font-medium" : "truncate font-semibold"}>
                      {enquiry.name}
                      {!enquiry.isRead && <span className="sr-only"> (unread)</span>}
                    </p>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {enquiry.email} · {formatDate(enquiry.createdAt)}
                  </p>
                  <p className="line-clamp-2 text-sm text-muted-foreground">{enquiry.message}</p>
                </button>
                {enquiry.productSlug && (
                  <a
                    href={`/shop/${enquiry.productSlug}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs underline"
                  >
                    View product: {enquiry.productName ?? enquiry.productSlug}
                  </a>
                )}
              </div>
              <div className="flex shrink-0 flex-col items-end gap-2">
                <Select
                  value={enquiry.status}
                  disabled={pendingStatusIds.has(enquiry.id)}
                  onValueChange={(status) => updateStatusFor(enquiry.id, status)}
                >
                  <SelectTrigger aria-label={`Status for ${enquiry.name}'s enquiry`} className="w-32">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {/* Not an empty status too — Radix's own Select.Item
                        throws for an empty-string value (reserved for
                        "clear the selection"), and `status` has no check
                        constraint (0003), so it's a value this column
                        could genuinely hold. Found in review (CodeRabbit,
                        PR #48); same guard as EnquiryDetail's own fallback. */}
                    {enquiry.status !== "" && !STATUS_OPTIONS.some((option) => option.value === enquiry.status) && (
                      <SelectItem value={enquiry.status}>{enquiry.status}</SelectItem>
                    )}
                    {STATUS_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="pill-outline"
                  size="sm"
                  disabled={pendingReadIds.has(enquiry.id)}
                  onClick={() => toggleReadFor(enquiry.id, !enquiry.isRead)}
                >
                  {enquiry.isRead ? "Mark unread" : "Mark read"}
                </Button>
              </div>
            </div>
          )}
        />
      )}

      <AdminEditDrawer open={viewing !== null} onOpenChange={(open) => !open && setViewingId(null)} title={viewing?.name ?? ""}>
        {viewing !== null && (
          <EnquiryDetail
            enquiry={viewing}
            statusPending={pendingStatusIds.has(viewing.id)}
            readPending={pendingReadIds.has(viewing.id)}
            onStatusChange={(status) => updateStatusFor(viewing.id, status)}
            onToggleRead={() => toggleReadFor(viewing.id, !viewing.isRead)}
          />
        )}
      </AdminEditDrawer>
    </main>
  );
}
