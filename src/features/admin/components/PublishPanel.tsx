import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import {
  formatPublishedAt,
  publishErrorMessage,
  publishStatus,
  useLatestPublish,
  usePublishSite,
} from "../lib/adminPublish";

/** How often the status line re-checks the clock, so "Site updating"
 * turns into "Last published" on its own once the window passes. */
const CLOCK_TICK_MS = 15_000;

interface PublishPanelProps {
  className?: string;
}

/**
 * Phase 4 T10 (docs/decisions.md D-103): the "Publish changes" button, a
 * "Site updating" indicator and the last published time. Rendered once,
 * in the admin shell's top bar, so the owner can publish from any section
 * after editing, on a phone or a laptop.
 */
export function PublishPanel({ className }: PublishPanelProps) {
  const latest = useLatestPublish();
  const publish = usePublishSite();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const interval = window.setInterval(
      () => setNow(new Date()),
      CLOCK_TICK_MS,
    );
    return () => window.clearInterval(interval);
  }, []);

  const status = publishStatus(latest.data ?? null, now);

  function onPublish() {
    publish.mutate(undefined, {
      onSuccess: () => {
        setNow(new Date());
        toast.success(
          "Publishing your changes. The site usually updates within a few minutes.",
        );
      },
      onError: (error) => toast.error(publishErrorMessage(error)),
    });
  }

  let statusText: string;
  if (latest.isPending)
    statusText = "Checking when the site was last published…";
  else if (latest.isError)
    statusText = "Couldn't load when the site was last published.";
  else if (status.kind === "never")
    statusText = "Not published from the admin yet.";
  else if (status.kind === "updating")
    statusText = `Site updating. Published ${formatPublishedAt(status.publishedAt)}.`;
  else statusText = `Last published ${formatPublishedAt(status.publishedAt)}.`;

  return (
    <div
      className={cn("flex flex-wrap items-center gap-x-3 gap-y-1", className)}
      data-publish-panel
    >
      <p
        role="status"
        aria-live="polite"
        className="flex items-center text-xs text-muted-foreground"
      >
        {status.kind === "updating" && !latest.isPending && !latest.isError && (
          <span
            aria-hidden="true"
            className="mr-1.5 inline-block h-2 w-2 animate-pulse rounded-full bg-amber-500 motion-reduce:animate-none"
          />
        )}
        {statusText}
      </p>
      <Button
        type="button"
        size="sm"
        onClick={onPublish}
        disabled={publish.isPending}
      >
        {publish.isPending ? "Publishing…" : "Publish changes"}
      </Button>
    </div>
  );
}
