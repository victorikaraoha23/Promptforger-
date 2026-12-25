-- Keep the operation-aware lock contract in source control and enforce it at the database boundary.
alter table public.project_generation_locks
  add column if not exists operation text not null default 'workflow';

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

-- Storage uploads must hold an active upload lock for the matching owned project.
drop policy if exists "Users can upload their project assets" on storage.objects;
create policy "Users can upload their project assets"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'project-assets'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.projects p
    join public.project_generation_locks l on l.project_id = p.id
    where p.owner_id = (select auth.uid())
      and p.id::text = (storage.foldername(objects.name))[2]
      and p.archived_at is null
      and l.owner_id = (select auth.uid())
      and l.operation = 'upload'
      and l.expires_at > now()
  )
);

-- The metadata row must be created under the same upload lock.
drop policy if exists "Users can add files to their projects" on public.project_files;
create policy "Users can add files to their projects"
on public.project_files for insert to authenticated
with check (
  owner_id = (select auth.uid())
  and exists (
    select 1 from public.projects p
    join public.project_generation_locks l on l.project_id = p.id
    where p.id = project_files.project_id
      and p.owner_id = (select auth.uid())
      and p.archived_at is null
      and l.owner_id = (select auth.uid())
      and l.operation = 'upload'
      and l.expires_at > now()
  )
);
