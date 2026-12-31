-- Keep privileged writes off the exposed PostgREST schema.
-- Public RPCs remain SECURITY INVOKER and delegate to tightly scoped private implementations.

create schema if not exists private authorization postgres;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create or replace function private.acquire_project_generation_lock(
  p_project_id uuid,
  p_operation text default 'workflow'
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_acquired boolean := false;
begin
  if v_user is null or not exists (
    select 1 from public.projects p where p.id = p_project_id and p.owner_id = v_user
  ) then
    raise exception 'Project not found or unavailable';
  end if;
  if coalesce(p_operation, '') not in ('workflow', 'upload', 'delete', 'project_update', 'roadmap_reset') then
    raise exception 'Invalid project operation';
  end if;
  insert into public.project_generation_locks(project_id, owner_id, operation, expires_at)
  values (p_project_id, v_user, p_operation, now() + interval '3 minutes')
  on conflict (project_id) do update
    set owner_id = excluded.owner_id, operation = excluded.operation, expires_at = excluded.expires_at
    where public.project_generation_locks.expires_at < now()
  returning true into v_acquired;
  return coalesce(v_acquired, false);
end;
$$;

create or replace function private.release_project_generation_lock(p_project_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.project_generation_locks
  where project_id = p_project_id and owner_id = auth.uid();
$$;

create or replace function private.reserve_generation_usage()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_count integer;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user::text, 0));
  select count(*)::integer into v_count
  from public.generation_usage_reservations
  where owner_id = v_user and created_at >= now() - interval '24 hours';
  if v_count >= 20 then return false; end if;
  insert into public.generation_usage_reservations(owner_id) values (v_user);
  return true;
end;
$$;

revoke all on function private.acquire_project_generation_lock(uuid, text) from public, anon;
revoke all on function private.release_project_generation_lock(uuid) from public, anon;
revoke all on function private.reserve_generation_usage() from public, anon;
grant execute on function private.acquire_project_generation_lock(uuid, text) to authenticated;
grant execute on function private.release_project_generation_lock(uuid) to authenticated;
grant execute on function private.reserve_generation_usage() to authenticated;

create or replace function public.acquire_project_generation_lock(
  p_project_id uuid,
  p_operation text default 'workflow'
)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  select private.acquire_project_generation_lock(p_project_id, p_operation);
$$;

create or replace function public.release_project_generation_lock(p_project_id uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  select private.release_project_generation_lock(p_project_id);
$$;

create or replace function public.reserve_generation_usage()
returns boolean
language sql
security invoker
set search_path = ''
as $$
  select private.reserve_generation_usage();
$$;

revoke all on function public.acquire_project_generation_lock(uuid, text) from public, anon;
revoke all on function public.release_project_generation_lock(uuid) from public, anon;
revoke all on function public.reserve_generation_usage() from public, anon;
grant execute on function public.acquire_project_generation_lock(uuid, text) to authenticated;
grant execute on function public.release_project_generation_lock(uuid) to authenticated;
grant execute on function public.reserve_generation_usage() to authenticated;
