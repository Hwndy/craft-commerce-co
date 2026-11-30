-- Migration 0012_seed_pages (Phase 4 T7)
--
-- Migration 0005 created `public.pages` but never seeded it — T7's admin
-- screen needs real rows to edit, and `Contact.tsx` needs a real 'contact'
-- row to read once it stops importing src/content/contact.ts's own
-- `contactIntro` directly (docs/decisions.md D-95).
--
-- Only two rows, not the three the table's own column comment lists
-- ('about', 'contact', 'home-meta'): migration 0007_delete_about_region
-- removed the About region entirely (client feedback, D-71) — there is no
-- About page left anywhere in this app for a 'pages' row to back, so this
-- deliberately does not seed one.
--
-- Values are today's real placeholder content, not invented final copy
-- (AGENTS.md rule 10 — the owner's real About/Contact copy and SEO titles
-- are still an open input, docs/00-product-brief.md §5): 'contact's
-- `body_markdown` is the exact string src/content/contact.ts's own
-- `contactIntro` already holds; `seo_title`/`seo_description` are left
-- null for the owner to fill in via T7's own admin screen, same as every
-- other still-pending content field in this project.
insert into public.pages (key, title, body_markdown) values
  ('contact', 'Contact', 'Commissions, collaborations, press or a question about a belt.'),
  ('home-meta', 'Home', '');
