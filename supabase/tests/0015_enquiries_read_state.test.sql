-- pgTAP tests for migration 0015_enquiries_read_state.
-- `is_read` is a plain column on an existing table, covered by the same
-- "admin updates enquiries" RLS policy (0003) that already covers
-- `status` — no RPC, no new policy. This file only has to prove the
-- column's own default and that writing it is still admin-only.
--
-- enquiries has NO select policy for anon/non-admin at all (0003's own
-- test file's own comment) — so verifying "a blocked write had no
-- effect" by querying back as that same role would return nothing
-- whether or not the write actually happened, telling us nothing (the
-- exact trap migration 0010's own pgTAP file hit and fixed, D-85 update
-- 6). Every "still unchanged" check below reads back as postgres
-- (bypasses RLS: table owner) instead.
--
-- Whether a blocked UPDATE raises (grant-level 42501) or just silently
-- matches zero rows (RLS-level) isn't asserted either way — both read as
-- "the row is unchanged" from the caller's side, which is the actual
-- guarantee this migration needs. Each attempt is wrapped so either
-- outcome lets the test carry on to that shared assertion.

begin;
create extension if not exists pgtap;

select plan(8);

-- Fixture, inserted as postgres (bypasses RLS: table owner). `is_read`
-- deliberately omitted (found in review, Greptile, PR #48): setting it
-- explicitly to false here would make the very next assertion pass even
-- if the column's own default changed, since it'd just be echoing back
-- what this insert itself set, not what a real new visitor enquiry gets.
insert into public.enquiries (id, name, email, message, status)
values ('00000000-0000-0000-0000-000000000300', 'pgtap-test: enquirer', 'test@example.com', 'pgtap-test: message', 'new');

select results_eq(
  $$ select is_read from public.enquiries where id = '00000000-0000-0000-0000-000000000300' $$,
  $$ values (false) $$,
  'is_read defaults to false'
);

-- ===== anonymous =====
set local role anon;

do $$ begin
  update public.enquiries set is_read = true where id = '00000000-0000-0000-0000-000000000300';
exception when others then null;
end $$;

-- Still impersonating anon here, deliberately before reset role below —
-- 0003's own "no public policy at all" guarantee is itself the thing
-- being checked, so this has to run as anon, not as postgres.
select is_empty(
  $$ select id from public.enquiries where id = '00000000-0000-0000-0000-000000000300' $$,
  'anon: still can''t see the row at all (0003''s own "no public policy" guarantee, unaffected by this migration)'
);

reset role;

select results_eq(
  $$ select is_read from public.enquiries where id = '00000000-0000-0000-0000-000000000300' $$,
  $$ values (false) $$,
  'anon: is_read is unchanged after a blocked update attempt'
);

-- ===== authenticated, non-admin =====
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","app_metadata":{}}';

do $$ begin
  update public.enquiries set is_read = true, status = 'actioned' where id = '00000000-0000-0000-0000-000000000300';
exception when others then null;
end $$;

reset role;

select results_eq(
  $$ select is_read from public.enquiries where id = '00000000-0000-0000-0000-000000000300' $$,
  $$ values (false) $$,
  'non-admin authenticated: is_read is unchanged after a blocked update attempt'
);

select results_eq(
  $$ select status from public.enquiries where id = '00000000-0000-0000-0000-000000000300' $$,
  $$ values ('new'::text) $$,
  'non-admin authenticated: status is unchanged after the same blocked attempt'
);

-- ===== admin =====
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","app_metadata":{"role":"admin"}}';

select lives_ok(
  $$ update public.enquiries set is_read = true where id = '00000000-0000-0000-0000-000000000300' $$,
  'admin: can set is_read'
);

select results_eq(
  $$ select is_read from public.enquiries where id = '00000000-0000-0000-0000-000000000300' $$,
  $$ values (true) $$,
  'admin: is_read actually changed'
);

select lives_ok(
  $$ update public.enquiries set status = 'actioned' where id = '00000000-0000-0000-0000-000000000300' $$,
  'admin: can set status, independently of is_read'
);

reset role;

select * from finish();
rollback;
