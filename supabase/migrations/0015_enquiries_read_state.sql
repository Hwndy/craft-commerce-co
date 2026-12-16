-- Migration 0015_enquiries_read_state (Phase 4 T9)
--
-- The enquiries table (0003_shop_and_enquiries) has no read/unread field —
-- only `status text default 'new'`, free text with no enum. T9's own brief
-- line lists "unread count, read/unread toggle, status" as three separate
-- things, and FR-7.5 says "read/unread *and* CSV export" — read/unread is
-- its own concept, not an alias for `status` (which stays a free-text
-- triage field the admin sets independently, e.g. 'new'/'actioned'/
-- 'archived'). This adds the missing column.
--
-- No RLS change: the existing "admin updates enquiries" policy (0003,
-- `for update ... using (is_admin()) with check (is_admin())`) already
-- covers writing this column — it's a plain `for update`, not scoped to a
-- column list. No RPC needed either: this is always a single-table,
-- single-statement update (status or is_read, never both tables), so it's
-- already atomic without one.

alter table public.enquiries add column is_read boolean not null default false;
