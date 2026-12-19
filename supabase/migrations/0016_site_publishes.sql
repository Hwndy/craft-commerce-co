-- Migration 0016_site_publishes (Phase 4 T10, docs/decisions.md D-103)
--
-- The admin's "Publish changes" button inserts one row here. A Supabase
-- Database Webhook on INSERT into this table (set up in the dashboard,
-- docs/admin-setup.md §5) then POSTs to the Vercel deploy hook, so the
-- site rebuilds. The deploy hook URL never touches this repo or the
-- browser: anyone who has it can trigger builds, so it lives only in the
-- webhook's own config in the Supabase dashboard.
--
-- The table doubles as the publish history: the admin reads the newest
-- row for "Last published" and the "Site updating" indicator.

create table public.site_publishes (
  id bigint generated always as identity primary key,
  requested_by uuid,
  requested_at timestamptz not null default now()
);

create index site_publishes_requested_at_idx on public.site_publishes (requested_at desc);

-- How long after one publish the next is refused. A double tap, or two
-- open admin tabs, would otherwise start two builds back to back for the
-- same content.
create or replace function public.site_publishes_before_insert() returns trigger
language plpgsql set search_path = public as $$
begin
  -- Never trust the client for who or when: both are set here, so a
  -- caller can't backdate a row to slip past the cooldown below, or
  -- record a publish in someone else's name.
  new.requested_by := auth.uid();
  new.requested_at := now();

  -- Serialise publishes (found in review, Greptile, PR #52): without this,
  -- two tabs publishing at the same moment could each run the check below
  -- before the other's row commits, and both start a build. The lock is
  -- held until this transaction ends, so a second publish waits for the
  -- first to commit and then sees its row. Each statement in a volatile
  -- plpgsql function takes a fresh snapshot under READ COMMITTED, so the
  -- check after the lock does see it.
  perform pg_advisory_xact_lock(hashtext('public.site_publishes cooldown'));

  if exists (
    select 1 from public.site_publishes
    where requested_at > now() - interval '60 seconds'
  ) then
    raise exception 'publish_cooldown: the site was published less than a minute ago'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

create trigger site_publishes_before_insert before insert on public.site_publishes
  for each row execute function public.site_publishes_before_insert();

alter table public.site_publishes enable row level security;

-- Admin only, both ways. No update or delete policy for anyone: the
-- history is append-only. Anonymous visitors can neither read nor write.
create policy "admin reads site publishes" on public.site_publishes
  for select to authenticated using (public.is_admin());
create policy "admin requests a site publish" on public.site_publishes
  for insert to authenticated with check (public.is_admin());
