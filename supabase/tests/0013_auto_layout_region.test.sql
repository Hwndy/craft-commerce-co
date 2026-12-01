-- pgTAP tests for migration 0013_auto_layout_region.
-- auto_layout_region: the RPC that makes the admin Layout screen's
-- "Auto layout" button atomic — same pattern as migration 0011's own
-- reorder_photos/reorder_photo_sets.
--
-- All fixtures and assertions are scoped to a 'pgtap-test-%' region,
-- same convention as every other admin-write-RPC test file this project
-- has. Learned from those same files (docs/decisions.md D-85 update 6):
-- verifying "the write was blocked/had no effect" must be checked as
-- `postgres` (bypasses RLS), not as the same restricted role that made
-- the write attempt, or "blocked" and "happened but now unreadable" look
-- identical.

begin;
create extension if not exists pgtap;

select plan(9);

-- Fixture data, inserted as postgres (bypasses RLS: table owner).
-- node_type 'region-label': the one node type that genuinely exists in
-- real data today (docs/decisions.md D-96) — the RPC itself doesn't care
-- which type it's moving, this just matches reality.
insert into public.canvas_nodes (id, region, node_type, x, y, width, height, rotation, published)
values
  ('00000000-0000-0000-0000-000000000500', 'pgtap-test-region', 'region-label', 0, 0, 100, 100, 0, false),
  ('00000000-0000-0000-0000-000000000501', 'pgtap-test-region', 'region-label', 10, 10, 100, 100, 0, false);

-- ===== anonymous: EXECUTE itself is revoked, regardless of RLS =====
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';

select throws_ok(
  $$ select public.auto_layout_region(
       array['00000000-0000-0000-0000-000000000500']::uuid[],
       array[1]::double precision[], array[1]::double precision[], array[0]::double precision[]
     ) $$,
  '42501', null,
  'anon: cannot execute auto_layout_region'
);

reset role;

-- ===== authenticated, non-admin: has EXECUTE, but RLS (security
-- invoker) still gates the UPDATE inside to is_admin() — matches 0 of
-- the 2 requested rows, which the row-count guard turns into an error. =====
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","app_metadata":{}}';

select throws_ok(
  $$ select public.auto_layout_region(
       array['00000000-0000-0000-0000-000000000500', '00000000-0000-0000-0000-000000000501']::uuid[],
       array[200, 300]::double precision[], array[200, 300]::double precision[], array[0, 0]::double precision[]
     ) $$,
  null, 'auto_layout_region matched 0 of 2 rows',
  'non-admin authenticated: auto_layout_region is rejected (RLS matches nothing)'
);

reset role;
select results_eq(
  $$ select id, x, y from public.canvas_nodes
     where id in ('00000000-0000-0000-0000-000000000500', '00000000-0000-0000-0000-000000000501')
     order by id $$,
  $$ values
      ('00000000-0000-0000-0000-000000000500'::uuid, 0::double precision, 0::double precision),
      ('00000000-0000-0000-0000-000000000501'::uuid, 10::double precision, 10::double precision) $$,
  'non-admin authenticated: left x/y unchanged (RLS silently matched nothing)'
);

-- ===== admin =====
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","app_metadata":{"role":"admin"}}';

select lives_ok(
  $$ select public.auto_layout_region(
       array['00000000-0000-0000-0000-000000000500', '00000000-0000-0000-0000-000000000501']::uuid[],
       array[200, 300]::double precision[], array[250, 350]::double precision[], array[0, 0]::double precision[]
     ) $$,
  'admin: auto_layout_region succeeds'
);

select results_eq(
  $$ select id, x, y, rotation from public.canvas_nodes
     where id in ('00000000-0000-0000-0000-000000000500', '00000000-0000-0000-0000-000000000501')
     order by id $$,
  $$ values
      ('00000000-0000-0000-0000-000000000500'::uuid, 200::double precision, 250::double precision, 0::double precision),
      ('00000000-0000-0000-0000-000000000501'::uuid, 300::double precision, 350::double precision, 0::double precision) $$,
  'admin: both nodes repositioned in one call, not left half-applied'
);

-- A genuinely stale id (deleted, or never existed) — same guard as the
-- non-admin case above catches, from a different cause.
select throws_ok(
  $$ select public.auto_layout_region(
       array['00000000-0000-0000-0000-000000000500', '00000000-0000-0000-0000-000000000599']::uuid[],
       array[1, 1]::double precision[], array[1, 1]::double precision[], array[0, 0]::double precision[]
     ) $$,
  null, 'auto_layout_region matched 1 of 2 rows',
  'admin: a stale/unknown id in the batch raises instead of silently partially applying'
);

select results_eq(
  $$ select x, y from public.canvas_nodes where id = '00000000-0000-0000-0000-000000000500' $$,
  $$ values (200::double precision, 250::double precision) $$,
  'admin: the stale-id attempt above left the still-real row untouched (whole call rejected)'
);

-- Mismatched array lengths — a client bug, not a data problem — raises
-- before attempting any update at all.
select throws_ok(
  $$ select public.auto_layout_region(
       array['00000000-0000-0000-0000-000000000500']::uuid[],
       array[1, 2]::double precision[], array[1]::double precision[], array[0]::double precision[]
     ) $$,
  null, 'p_ids, p_xs, p_ys and p_rotations must all be the same length',
  'admin: mismatched array lengths are rejected before any write'
);

select results_eq(
  $$ select x, y from public.canvas_nodes where id = '00000000-0000-0000-0000-000000000500' $$,
  $$ values (200::double precision, 250::double precision) $$,
  'admin: the mismatched-length attempt above made no change at all'
);

select * from finish();
rollback;
