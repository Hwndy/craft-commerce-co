import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { AdminEditDrawer } from "./components/AdminEditDrawer";
import { PageForm, type PageFormHandle } from "./components/PageForm";
import { useAdminPages, type AdminPageRow, type PageKey } from "./lib/adminPages";

const PAGE_DESCRIPTION: Record<PageKey, string> = {
  contact: "The intro text shown on the Contact region, plus its search-result title and description.",
  "home-meta": "The search-result title and description for the site's home page.",
};

/**
 * T7's real Pages admin (FR-7.4) — replaces AdminSectionPlaceholder.
 * Unlike Products/Photos, `pages` is a fixed two-row set (About no longer
 * exists — docs/decisions.md D-95): no create, no delete, no search, so
 * this deliberately doesn't reach for AdminList — just two fixed cards,
 * each opening PageForm in the existing edit drawer.
 */
export default function AdminPages() {
  const { data: pages, isLoading, isError, refetch } = useAdminPages();
  const [editing, setEditing] = useState<AdminPageRow | null>(null);
  const formRef = useRef<PageFormHandle>(null);

  // Same "don't let the Sheet's own X/Escape/overlay-click skip the
  // unsaved-changes check" fix AdminProducts.tsx/AdminPhotos.tsx already
  // have (found in review, CodeRabbit, PR #38, on that earlier task).
  function requestClose() {
    if (formRef.current && !formRef.current.confirmClose()) return;
    setEditing(null);
  }

  return (
    <main className="p-6">
      <h1 className="mb-4 text-2xl font-heading">Pages</h1>

      {isError ? (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <p className="text-destructive">Couldn't load pages.</p>
          <Button type="button" variant="pill-outline" size="sm" className="mt-2" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      ) : isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : (
        <div className="space-y-3">
          {(pages ?? []).map((page) => (
            <button
              key={page.key}
              type="button"
              onClick={() => setEditing(page)}
              className="w-full rounded-md border border-border p-4 text-left hover:bg-accent"
            >
              <p className="font-medium">{page.title}</p>
              <p className="text-sm text-muted-foreground">{PAGE_DESCRIPTION[page.key]}</p>
            </button>
          ))}
        </div>
      )}

      <AdminEditDrawer open={editing !== null} onOpenChange={(open) => !open && requestClose()} title={editing?.title ?? ""}>
        {editing !== null && <PageForm ref={formRef} key={editing.key} page={editing} onClose={() => setEditing(null)} />}
      </AdminEditDrawer>
    </main>
  );
}
