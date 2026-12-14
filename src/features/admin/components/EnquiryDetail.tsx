import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import type { AdminEnquiryRow } from "../lib/adminEnquiries";

// A small, curated triage set (0003's own comment: "triaging a status,
// e.g. 'new' -> 'actioned'") — status itself stays free text at the
// database level (no enum, no check constraint), so a row created before
// this set existed, or set by hand, always still has its own value
// offered via the extra SelectItem below rather than disappearing.
const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: "new", label: "New" },
  { value: "actioned", label: "Actioned" },
  { value: "archived", label: "Archived" },
];

export interface EnquiryDetailProps {
  enquiry: AdminEnquiryRow;
  /** True while this enquiry's own status/read write is in flight —
   * disables the matching control so a second click can't start before
   * the first settles (found in review, Greptile, PR #48: the list row's
   * own identical controls have the same guard, for the same reason). */
  statusPending: boolean;
  readPending: boolean;
  onStatusChange: (status: string) => void;
  onToggleRead: () => void;
}

/**
 * T9's read-only enquiry detail (FR-7.5) — shown in the existing edit
 * drawer. Unlike T5–T8's own forms, there's nothing here the admin
 * authors (name/email/message are the visitor's own words, not editable)
 * so this isn't a react-hook-form at all: status and read/unread are
 * each their own immediate mutation, same controls as the list row's
 * own, just with room for the full message.
 */
export function EnquiryDetail({ enquiry, statusPending, readPending, onStatusChange, onToggleRead }: EnquiryDetailProps) {
  const statusKnown = STATUS_OPTIONS.some((option) => option.value === enquiry.status);

  return (
    <div className="space-y-4 p-1">
      <div>
        <p className="font-medium">{enquiry.name}</p>
        <a href={`mailto:${enquiry.email}`} className="text-sm text-muted-foreground underline">
          {enquiry.email}
        </a>
      </div>

      <p className="text-xs text-muted-foreground">
        {new Date(enquiry.createdAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}
      </p>

      {enquiry.productSlug && (
        <a
          href={`/shop/${enquiry.productSlug}`}
          target="_blank"
          rel="noreferrer"
          className="text-sm underline"
        >
          View product: {enquiry.productName ?? enquiry.productSlug}
        </a>
      )}

      <p className="whitespace-pre-wrap text-sm">{enquiry.message}</p>

      <div className="flex items-center justify-between gap-2 border-t border-border pt-4">
        <div className="space-y-1">
          <span className="text-sm font-medium">Status</span>
          <Select value={enquiry.status} disabled={statusPending} onValueChange={onStatusChange}>
            <SelectTrigger aria-label={`Status for ${enquiry.name}'s enquiry`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {/* Not `enquiry.status === ""` too — Radix's own Select.Item
                  throws for an empty-string value (it's reserved to mean
                  "clear the selection"), and `status` has no check
                  constraint (0003) so an empty string is a value this
                  column could genuinely hold, however it got there.
                  Found in review (CodeRabbit, PR #48). */}
              {!statusKnown && enquiry.status !== "" && (
                <SelectItem value={enquiry.status}>{enquiry.status}</SelectItem>
              )}
              {STATUS_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button type="button" variant="pill-outline" disabled={readPending} onClick={onToggleRead}>
          {enquiry.isRead ? "Mark unread" : "Mark read"}
        </Button>
      </div>
    </div>
  );
}

export { STATUS_OPTIONS };
