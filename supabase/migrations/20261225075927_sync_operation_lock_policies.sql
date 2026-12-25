-- File metadata must be written under the same upload lock as its storage object.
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
