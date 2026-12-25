-- Distinguish uploads, deletes and normal workflow writes at the database boundary.
alter table public.project_generation_locks
  add column if not exists operation text not null default 'workflow'
  check (operation in ('workflow', 'upload', 'delete', 'project_update'));

create or replace function public.acquire_project_generation_lock(
  p_project_id uuid,
  p_operation text default 'workflow'
)
returns boolean
language plpgsql
security invoker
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
  if p_operation not in ('workflow', 'upload', 'delete', 'project_update') then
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
