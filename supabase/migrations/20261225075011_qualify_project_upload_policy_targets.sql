-- Storage uploads require a live upload lock for the owned, non-archived project.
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
