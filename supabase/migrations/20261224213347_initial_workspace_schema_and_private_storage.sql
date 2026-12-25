create extension if not exists pgcrypto;

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 100),
  description text not null default '',
  source text not null default 'idea' check (source in ('idea','github','existing')),
  github_url text,
  stack text[] not null default '{}',
  status text not null default 'discovery' check (status in ('discovery','planning','building','paused','completed','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index projects_owner_updated_idx on public.projects(owner_id, updated_at desc);

create table public.requirements (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 180),
  description text not null default '',
  category text not null default 'Functional' check (category in ('Functional','Non-functional','Constraint','Assumption','Open question')),
  priority text not null default 'Must' check (priority in ('Must','Should','Could')),
  status text not null default 'Draft' check (status in ('Draft','Needs review','Approved')),
  acceptance_criteria text not null default '',
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index requirements_project_position_idx on public.requirements(project_id, position, created_at);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger projects_set_updated_at
before update on public.projects
for each row execute function public.set_updated_at();

create trigger requirements_set_updated_at
before update on public.requirements
for each row execute function public.set_updated_at();

alter table public.projects enable row level security;
alter table public.requirements enable row level security;

create policy "Users can read their own projects"
on public.projects for select to authenticated
using ((select auth.uid()) = owner_id);

create policy "Users can create their own projects"
on public.projects for insert to authenticated
with check ((select auth.uid()) = owner_id);

create policy "Users can update their own projects"
on public.projects for update to authenticated
using ((select auth.uid()) = owner_id)
with check ((select auth.uid()) = owner_id);

create policy "Users can delete their own projects"
on public.projects for delete to authenticated
using ((select auth.uid()) = owner_id);

create policy "Users can read requirements in their projects"
on public.requirements for select to authenticated
using (
  (select auth.uid()) = owner_id
  and exists (
    select 1 from public.projects p
    where p.id = project_id and p.owner_id = (select auth.uid())
  )
);

create policy "Users can create requirements in their projects"
on public.requirements for insert to authenticated
with check (
  (select auth.uid()) = owner_id
  and exists (
    select 1 from public.projects p
    where p.id = project_id and p.owner_id = (select auth.uid())
  )
);

create policy "Users can update requirements in their projects"
on public.requirements for update to authenticated
using (
  (select auth.uid()) = owner_id
  and exists (
    select 1 from public.projects p
    where p.id = project_id and p.owner_id = (select auth.uid())
  )
)
with check (
  (select auth.uid()) = owner_id
  and exists (
    select 1 from public.projects p
    where p.id = project_id and p.owner_id = (select auth.uid())
  )
);

create policy "Users can delete requirements in their projects"
on public.requirements for delete to authenticated
using (
  (select auth.uid()) = owner_id
  and exists (
    select 1 from public.projects p
    where p.id = project_id and p.owner_id = (select auth.uid())
  )
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'project-assets',
  'project-assets',
  false,
  26214400,
  array['image/png','image/jpeg','image/webp','application/pdf','text/plain','text/markdown','application/json']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "Users can read their project assets"
on storage.objects for select to authenticated
using (
  bucket_id = 'project-assets'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Users can upload their project assets"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'project-assets'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Users can update their project assets"
on storage.objects for update to authenticated
using (
  bucket_id = 'project-assets'
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id = 'project-assets'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Users can delete their project assets"
on storage.objects for delete to authenticated
using (
  bucket_id = 'project-assets'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
