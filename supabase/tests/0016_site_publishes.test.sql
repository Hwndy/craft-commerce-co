-- pgTAP tests for migration 0016_site_publishes (Phase 4 T10).
-- Proves: admin-only read and insert, the trigger owns who/when, the
-- one-minute cooldown, and that the history is append-only.
--
-- site_publishes has no select policy for anon/non-admin, so "a blocked
-- insert had no effect" is always checked back as postgres (table owner,
-- bypasses RLS), same reasoning as 0015's own test file.

begin;
create extension if not exists pgtap;

select plan(13);

select has_table('public', 'site_publishes', 'site_publishes exists');

select results_eq(
  $$ select relrowsecurity from pg_class where oid = 'public.site_publishes'::regclass $$,
  $$ values (true) $$,
  'RLS is enabled on site_publishes'
);

-- Two simultaneous publishes can't be raced in one pgTAP session, so this
-- checks the serialising lock is in place (Greptile, PR #52).
select ok(
  (select prosrc like '%pg_advisory_xact_lock%' from pg_proc where oid = 'public.site_publishes_before_insert'::regproc),
  'the cooldown check is serialised with a transaction lock'
);

-- ===== anonymous =====
set local role anon;

select throws_ok(
  $$ insert into public.site_publishes default values $$,
  '42501',
  null,
  'anon: cannot request a publish'
);

reset role;

select is(
  (select count(*)::int from public.site_publishes),
  0,
  'anon: no row was written'
);

-- ===== authenticated, non-admin =====
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000000a1","app_metadata":{}}';

select throws_ok(
  $$ insert into public.site_publishes default values $$,
  '42501',
  null,
  'non-admin authenticated: cannot request a publish'
);

reset role;

select is(
  (select count(*)::int from public.site_publishes),
  0,
  'non-admin authenticated: no row was written'
);

-- ===== admin =====
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000000a2","app_metadata":{"role":"admin"}}';

select lives_ok(
  $$ insert into public.site_publishes (requested_by, requested_at)
     values ('00000000-0000-0000-0000-0000000000ff', now() - interval '1 day') $$,
  'admin: can request a publish'
);

select results_eq(
  $$ select requested_by, requested_at = now() from public.site_publishes $$,
  $$ values ('00000000-0000-0000-0000-0000000000a2'::uuid, true) $$,
  'admin: the trigger records the caller and the real time, ignoring the values sent'
);

select throws_ok(
  $$ insert into public.site_publishes default values $$,
  'P0001',
  'publish_cooldown: the site was published less than a minute ago',
  'admin: a second publish within a minute is refused'
);

do $$ begin
  update public.site_publishes set requested_at = now() - interval '1 day';
  delete from public.site_publishes;
exception when others then null;
end $$;

reset role;

select results_eq(
  $$ select count(*)::int, bool_and(requested_at = now()) from public.site_publishes $$,
  $$ values (1, true) $$,
  'admin: history is append-only (update and delete change nothing)'
);

-- Age the existing row past the cooldown as postgres, then publish again.
update public.site_publishes set requested_at = now() - interval '2 minutes';

set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000000a2","app_metadata":{"role":"admin"}}';

select lives_ok(
  $$ insert into public.site_publishes default values $$,
  'admin: can publish again once the minute has passed'
);

select is(
  (select count(*)::int from public.site_publishes),
  2,
  'admin: can read the whole publish history'
);

reset role;

select * from finish();
rollback;
