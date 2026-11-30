-- pgTAP tests for migration 0012_seed_pages.
-- Confirms the real 'contact'/'home-meta' rows this migration seeds exist
-- with the expected starting content, and that no 'about' row was
-- seeded alongside them (migration 0007 removed that region entirely —
-- docs/decisions.md D-95). Scoped to these two keys specifically, not a
-- whole-table row count, in case a later migration adds more pages.

begin;
create extension if not exists pgtap;

select plan(5);

select results_eq(
  $$ select title, body_markdown from public.pages where key = 'contact' $$,
  $$ values ('Contact'::text, 'Commissions, collaborations, press or a question about a belt.'::text) $$,
  'contact: seeded with the real placeholder intro text'
);

select results_eq(
  $$ select title, body_markdown from public.pages where key = 'home-meta' $$,
  $$ values ('Home'::text, ''::text) $$,
  'home-meta: seeded, body empty (SEO-fields-only page)'
);

select results_eq(
  $$ select seo_title, seo_description from public.pages where key = 'contact' $$,
  $$ values (null::text, null::text) $$,
  'contact: SEO fields left null for the owner to fill in, not invented'
);

select results_eq(
  $$ select count(*)::int from public.pages where key = 'about' $$,
  $$ values (0) $$,
  'about: deliberately not seeded — the region no longer exists (migration 0007)'
);

select results_eq(
  $$ select count(*)::int from public.pages where key in ('contact', 'home-meta') $$,
  $$ values (2) $$,
  'exactly one row per seeded key, not duplicated'
);

select * from finish();
rollback;
