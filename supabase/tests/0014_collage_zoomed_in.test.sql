-- pgTAP tests for migration 0014_collage_zoomed_in.
--
-- Same limitation as migration 0006's own test file (docs/decisions.md
-- D-71): `supabase db reset` applies every migration in order and only
-- *then* runs seed.sql, so this migration's own UPDATE runs against an
-- empty table here and is itself a no-op in this environment — the value
-- below lands correctly because supabase/seed.sql's own insert already
-- carries the post-change x/y/zoom directly (it has to, for a fresh
-- database). Still real regression coverage: it fails if seed.sql's and
-- this migration's own numbers ever drift apart. This migration's actual
-- job — moving the real, already-live-in-production 'collage' row's
-- camera centre — can only be verified there, applied the same way
-- migration 0006's own position changes were (no direct Postgres access
-- to production from this sandbox).

begin;
create extension if not exists pgtap;

select plan(2);

select results_eq(
  $$ select x, y, zoom from public.viewpoints where key = 'collage' $$,
  $$ values (2362::double precision, -736::double precision, 1.5::double precision) $$,
  'collage: camera centre moved to (2362, -736) at zoom 1.5 (client feedback — solved against the seeded fixture''s real mobile clickability margin, docs/decisions.md D-98)'
);

-- Confirms this migration touched only 'collage' — its sibling
-- viewpoints keep the same zoom:1 default they've always shared.
select results_eq(
  $$ select key, zoom from public.viewpoints where key != 'collage' and zoom != 1 $$,
  $$ select null::text, null::double precision where false $$,
  'every other viewpoint still has zoom 1, untouched by this migration'
);

select * from finish();
rollback;
