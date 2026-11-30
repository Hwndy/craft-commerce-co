import { zodResolver } from "@hookform/resolvers/zod";
import { forwardRef, useImperativeHandle } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { renderMarkdownLite } from "@/lib/markdownLite";

import { type AdminPageRow, useUpdatePage } from "../lib/adminPages";
import { useUnsavedChangesWarning } from "../lib/useUnsavedChangesWarning";

// Soft guidance only, not a hard validation error — these are the widths
// a search result snippet typically truncates at, not a real constraint
// on what the owner can type (AGENTS.md rule 10: never block on a guess
// about their own copy).
const SEO_TITLE_SOFT_LIMIT = 60;
const SEO_DESCRIPTION_SOFT_LIMIT = 160;

const schema = z.object({
  bodyMarkdown: z.string(),
  seoTitle: z.string(),
  seoDescription: z.string(),
});
type FormValues = z.infer<typeof schema>;

function toDefaults(page: AdminPageRow): FormValues {
  return {
    bodyMarkdown: page.bodyMarkdown,
    seoTitle: page.seoTitle ?? "",
    seoDescription: page.seoDescription ?? "",
  };
}

export interface PageFormHandle {
  /** Same contract as ProductForm/PhotoSetForm's own handle — true = the
   * caller may close/unmount this form now. */
  confirmClose: () => boolean;
}

export interface PageFormProps {
  page: AdminPageRow;
  onClose: () => void;
}

function CharCount({ value, limit }: { value: string; limit: number }) {
  const over = value.length > limit;
  return <span className={over ? "text-destructive" : "text-muted-foreground"}>{value.length}/{limit}</span>;
}

/**
 * T7's page-copy editor (FR-7.4). `pages.key` is a fixed set now that
 * About is gone (docs/decisions.md D-95) — only 'contact' has a real,
 * rendered body (Contact.tsx); 'home-meta' backs the root document's own
 * `<title>`/meta description (wired at Phase 5's prerender step, not
 * here) and has no body field to show at all, so this form hides it
 * entirely for that key rather than showing an input with nothing reading
 * it.
 *
 * The "live preview" the brief asks for renders from react-hook-form's
 * own watched values below the fields, in the same scrollable drawer —
 * not a separate side-by-side pane, which wouldn't fit AdminEditDrawer's
 * existing `sm:max-w-md` width. renderMarkdownLite (not a markdown
 * library — see that file's own comment) backs the body preview; the SEO
 * preview is a plain mock of how a search result snippet reads, not a
 * real `<head>` injection.
 */
export const PageForm = forwardRef<PageFormHandle, PageFormProps>(function PageForm({ page, onClose }, ref) {
  const updatePage = useUpdatePage();
  const hasBody = page.key === "contact";

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: toDefaults(page),
  });

  const { confirmIfDirty } = useUnsavedChangesWarning(form.formState.isDirty);
  useImperativeHandle(ref, () => ({ confirmClose: confirmIfDirty }));

  const bodyMarkdown = form.watch("bodyMarkdown");
  const seoTitle = form.watch("seoTitle");
  const seoDescription = form.watch("seoDescription");

  async function onSubmit(values: FormValues) {
    await updatePage.mutateAsync({
      key: page.key,
      bodyMarkdown: values.bodyMarkdown,
      seoTitle: values.seoTitle || null,
      seoDescription: values.seoDescription || null,
    });
    onClose();
  }

  function handleClose() {
    if (confirmIfDirty()) onClose();
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="flex h-full flex-col">
      <div className="flex-1 space-y-6 overflow-y-auto p-1">
        {hasBody && (
          <div className="space-y-1">
            <label htmlFor="page-body" className="text-sm font-medium">
              Body
            </label>
            <Textarea id="page-body" rows={4} {...form.register("bodyMarkdown")} />
            <p className="text-xs text-muted-foreground">**bold**, *italic*, and [link text](https://…) are supported.</p>
          </div>
        )}

        <div className="space-y-1">
          <div className="flex items-baseline justify-between">
            <label htmlFor="page-seo-title" className="text-sm font-medium">
              SEO title
            </label>
            <CharCount value={seoTitle} limit={SEO_TITLE_SOFT_LIMIT} />
          </div>
          <Input id="page-seo-title" {...form.register("seoTitle")} />
        </div>

        <div className="space-y-1">
          <div className="flex items-baseline justify-between">
            <label htmlFor="page-seo-description" className="text-sm font-medium">
              SEO description
            </label>
            <CharCount value={seoDescription} limit={SEO_DESCRIPTION_SOFT_LIMIT} />
          </div>
          <Textarea id="page-seo-description" rows={3} {...form.register("seoDescription")} />
        </div>

        <div className="space-y-2 rounded-lg border border-border p-3">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Live preview</p>

          {hasBody && (
            <div
              className="font-body text-sm text-foreground [&_p+p]:mt-2 [&_a]:underline"
              dangerouslySetInnerHTML={{ __html: renderMarkdownLite(bodyMarkdown) || "<p class=\"italic text-muted-foreground\">Nothing to preview yet.</p>" }}
            />
          )}

          <div className={hasBody ? "border-t border-border pt-2" : undefined}>
            <p className="truncate text-base text-primary">{seoTitle || page.title}</p>
            <p className="truncate text-xs text-muted-foreground">alllifeworks.com</p>
            <p className="text-sm text-foreground/80">{seoDescription || "No SEO description yet."}</p>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-border p-4">
        <Button type="button" variant="pill-outline" onClick={handleClose}>
          Cancel
        </Button>
        <Button type="submit" variant="pill" disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
});
