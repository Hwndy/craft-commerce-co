/**
 * A deliberately tiny, dependency-free markdown renderer for `pages.
 * body_markdown` (Phase 4 T7, FR-7.4) — that column only ever holds a
 * sentence or two of marketing copy (the Contact intro, say), not
 * documents, so a real markdown library (headers, lists, code blocks,
 * tables) would be a lot of dependency for a feature this content never
 * needs. AGENTS.md rule 10 default: flagged to the owner as a choice, not
 * silently decided.
 *
 * Lives in src/lib, not under src/features/admin, even though the admin
 * is its only *editor*: PageForm.tsx's own live preview and Contact.tsx's
 * real, public rendering of the same `body_markdown` both need the exact
 * same output, and a public feature reaching into another feature's own
 * lib folder (here, admin's) for it would be a backwards dependency this
 * project's features don't otherwise have on each other.
 *
 * Supports exactly: **bold**, *italic*, [text](url) links, and blank-line
 * paragraph breaks. Escapes real HTML first, so admin-typed `<script>` (or
 * any other markup) can never execute — every caller sets this output via
 * `dangerouslySetInnerHTML` (PageForm's preview pane, Contact.tsx's real
 * rendering), so that escape is the only thing standing between admin
 * input and a real XSS hole, not a nice-to-have.
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** http(s) only — javascript:/data: etc. are deliberately refused rather
 * than escaped-and-left-clickable, the same "don't render an attacker-
 * controlled scheme as a real link" rule a full markdown/sanitizer
 * library would also enforce. */
function isSafeUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

export function renderMarkdownLite(markdown: string): string {
  const escaped = escapeHtml(markdown.trim());
  if (!escaped) return "";

  const withInline = escaped
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/\[(.+?)\]\(([^)]+)\)/g, (_match, text: string, url: string) =>
      isSafeUrl(url) ? `<a href="${url}" target="_blank" rel="noreferrer noopener">${text}</a>` : text
    );

  return withInline
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${paragraph.replace(/\n/g, "<br />")}</p>`)
    .join("");
}
