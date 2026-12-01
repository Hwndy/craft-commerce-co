-- Migration 0013_auto_layout_region (Phase 4 T8)
--
-- Same reasoning as migration 0011's own reorder_photos/reorder_photo_sets
-- (which this mirrors almost exactly): the admin's "Auto layout" button
-- recomputes a new x/y/rotation for every node in one region at once
-- (src/canvas/autoLayout.ts), and writing that back as one sequential
-- supabase-js .update() call per node risks leaving the region half-moved
-- if a later call in the sequence fails. One RPC, one statement, all or
-- nothing.
--
-- `security invoker` (the implicit default, named explicitly): runs as
-- whichever role calls it, so canvas_nodes' existing admin policy
-- (migration 0002, `for all to authenticated using (is_admin()) with
-- check (is_admin())`) applies exactly as if the client had called
-- `.from("canvas_nodes").update(...)` directly — this adds atomicity
-- across rows, not a new privilege. `set search_path = public` pins the
-- schema search path (same defence every function in this codebase
-- already applies). `revoke ... from anon` — migration 0004's own
-- precedent, since a fresh Supabase project's bootstrap grants EXECUTE on
-- every new function to anon/authenticated/service_role directly.
--
-- Same partial-match guard as 0011's own RPCs: if a node id in p_ids was
-- deleted, or is no longer visible under RLS, since the client built the
-- list this call is updating, the UPDATE would just match fewer rows and
-- still return success — the admin would see "laid out" for a region
-- that wasn't actually fully moved. Comparing the matched row count
-- against cardinality(p_ids) and raising turns that into a normal error
-- the client already retries from a fresh fetch.
create or replace function public.auto_layout_region(
  p_ids uuid[],
  p_xs double precision[],
  p_ys double precision[],
  p_rotations double precision[]
) returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_matched int;
begin
  if array_length(p_ids, 1) is distinct from array_length(p_xs, 1)
    or array_length(p_ids, 1) is distinct from array_length(p_ys, 1)
    or array_length(p_ids, 1) is distinct from array_length(p_rotations, 1)
  then
    raise exception 'p_ids, p_xs, p_ys and p_rotations must all be the same length';
  end if;

  update public.canvas_nodes n
  set x = u.x, y = u.y, rotation = u.rotation
  from unnest(p_ids, p_xs, p_ys, p_rotations) as u(id, x, y, rotation)
  where n.id = u.id;

  get diagnostics v_matched = row_count;
  if v_matched != cardinality(p_ids) then
    raise exception 'auto_layout_region matched % of % rows', v_matched, cardinality(p_ids);
  end if;
end;
$$;

revoke all on function public.auto_layout_region(uuid[], double precision[], double precision[], double precision[]) from public, anon;
grant execute on function public.auto_layout_region(uuid[], double precision[], double precision[], double precision[]) to authenticated;
