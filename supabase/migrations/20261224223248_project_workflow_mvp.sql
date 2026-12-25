-- PromptForge MVP workflow persistence.
alter table public.projects
  add column if not exists archived_at timestamptz,
  add column if not exists last_activity_at timestamptz not null default now();

alter table public.project_files
  add column if not exists extracted_text text,
  add column if not exists processing_status text not null default 'uploaded'
    check (processing_status in ('uploaded', 'processing', 'ready', 'failed')),
  add column if not exists processing_error text,
  add column if not exists source_type text not null default 'file'
    check (source_type in ('file', 'text', 'github'));

create table public.project_analyses (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('discovery', 'architecture', 'roadmap')),
  version integer not null default 1 check (version > 0),
  content jsonb not null default '{}'::jsonb,
  answers jsonb not null default '{}'::jsonb,
  model text,
  input_tokens integer,
  output_tokens integer,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, kind, version)
);
create index project_analyses_project_kind_idx on public.project_analyses(project_id, kind, version desc);

create table public.project_tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  task_key text not null,
  phase text not null default 'Foundation',
  title text not null check (char_length(trim(title)) between 1 and 180),
  description text not null default '',
  status text not null default 'todo' check (status in ('todo', 'ready', 'in_progress', 'blocked', 'completed')),
  priority text not null default 'Should' check (priority in ('Must', 'Should', 'Could')),
  acceptance_criteria text[] not null default '{}',
  verification text not null default '',
  prompt text not null default '',
  blocker text not null default '',
  notes text not null default '',
  evidence text not null default '',
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, task_key)
);
create index project_tasks_project_position_idx on public.project_tasks(project_id, position, created_at);
create index project_tasks_project_status_idx on public.project_tasks(project_id, status);

create table public.project_task_dependencies (
  task_id uuid not null references public.project_tasks(id) on delete cascade,
  depends_on_task_id uuid not null references public.project_tasks(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (task_id, depends_on_task_id),
  check (task_id <> depends_on_task_id)
);
create index project_task_dependencies_owner_idx on public.project_task_dependencies(owner_id);

create table public.project_activity (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (char_length(trim(event_type)) between 1 and 80),
  summary text not null check (char_length(trim(summary)) between 1 and 240),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index project_activity_project_created_idx on public.project_activity(project_id, created_at desc);

create or replace function public.touch_project_activity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    update public.projects set last_activity_at = now()
    where id = old.project_id and owner_id = old.owner_id;
    return old;
  end if;
  update public.projects set last_activity_at = now()
  where id = new.project_id and owner_id = new.owner_id;
  return new;
end;
$$;

create trigger analyses_touch_project
after insert or update on public.project_analyses
for each row execute function public.touch_project_activity();

create trigger tasks_touch_project_activity
after insert or update or delete on public.project_tasks
for each row execute function public.touch_project_activity();

create trigger project_activity_touch_project
after insert on public.project_activity
for each row execute function public.touch_project_activity();

create trigger analyses_set_updated_at
before update on public.project_analyses
for each row execute function public.set_updated_at();

create trigger project_tasks_set_updated_at
before update on public.project_tasks
for each row execute function public.set_updated_at();

alter table public.project_analyses enable row level security;
alter table public.project_tasks enable row level security;
alter table public.project_task_dependencies enable row level security;
alter table public.project_activity enable row level security;

create policy "Users can manage their project analyses"
on public.project_analyses for all to authenticated
using ((select auth.uid()) = owner_id and exists (
  select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())
))
with check ((select auth.uid()) = owner_id and exists (
  select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())
));

create policy "Users can manage their project tasks"
on public.project_tasks for all to authenticated
using ((select auth.uid()) = owner_id and exists (
  select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())
))
with check ((select auth.uid()) = owner_id and exists (
  select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())
));

create policy "Users can read dependencies for their project tasks"
on public.project_task_dependencies for select to authenticated
using ((select auth.uid()) = owner_id and exists (
  select 1 from public.project_tasks t
  join public.project_tasks d on d.id = depends_on_task_id
  where t.id = task_id and t.owner_id = (select auth.uid())
    and d.owner_id = (select auth.uid()) and t.project_id = d.project_id
));

create policy "Users can add dependencies within their projects"
on public.project_task_dependencies for insert to authenticated
with check ((select auth.uid()) = owner_id and exists (
  select 1 from public.project_tasks t
  join public.project_tasks d on d.id = depends_on_task_id
  where t.id = task_id and t.owner_id = (select auth.uid())
    and d.owner_id = (select auth.uid()) and t.project_id = d.project_id
));

create policy "Users can remove dependencies within their projects"
on public.project_task_dependencies for delete to authenticated
using ((select auth.uid()) = owner_id and exists (
  select 1 from public.project_tasks t
  join public.project_tasks d on d.id = depends_on_task_id
  where t.id = task_id and t.owner_id = (select auth.uid())
    and d.owner_id = (select auth.uid()) and t.project_id = d.project_id
));

create policy "Users can read their project activity"
on public.project_activity for select to authenticated
using ((select auth.uid()) = owner_id and exists (
  select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())
));

create policy "Users can add their project activity"
on public.project_activity for insert to authenticated
with check ((select auth.uid()) = owner_id and exists (
  select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())
));

create policy "Users can update their project file records"
on public.project_files for update to authenticated
using ((select auth.uid()) = owner_id and exists (
  select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())
))
with check ((select auth.uid()) = owner_id and exists (
  select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())
));
