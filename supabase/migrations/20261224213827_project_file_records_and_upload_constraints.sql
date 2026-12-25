alter table public.projects drop constraint if exists projects_source_check;
alter table public.projects
  add constraint projects_source_check
  check (source in ('idea','readme','github','files'));

create table public.project_files (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null,
  mime_type text not null default 'application/octet-stream',
  size_bytes bigint not null check (size_bytes >= 0),
  created_at timestamptz not null default now()
);

create index project_files_project_created_idx on public.project_files(project_id, created_at desc);
alter table public.project_files enable row level security;

create policy "Users can read their project file records"
on public.project_files for select to authenticated
using ((select auth.uid()) = owner_id and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())));

create policy "Users can add files to their projects"
on public.project_files for insert to authenticated
with check ((select auth.uid()) = owner_id and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())));

create policy "Users can delete their project file records"
on public.project_files for delete to authenticated
using ((select auth.uid()) = owner_id and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())));

update storage.buckets set allowed_mime_types = array[
  'image/png','image/jpeg','image/webp','application/pdf','text/plain','text/markdown','application/json',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/yaml','text/yaml','text/x-yaml',
  'application/javascript','text/javascript','text/typescript'
] where id = 'project-assets';
