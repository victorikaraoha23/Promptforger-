-- Preserve every prior implementation roadmap before allowing project inputs to change.
alter table public.project_generation_locks
  drop constraint if exists project_generation_locks_operation_check;
alter table public.project_generation_locks
  add constraint project_generation_locks_operation_check
  check (operation in ('workflow', 'upload', 'delete', 'project_update', 'roadmap_reset'));

create table public.project_roadmap_archives (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  roadmap_analysis_id uuid references public.project_analyses(id) on delete set null,
  roadmap_version integer not null check (roadmap_version > 0),
  context_version integer not null check (context_version > 0),
  reason text not null default 'User requested a roadmap reset' check (char_length(trim(reason)) between 1 and 500),
  task_count integer not null check (task_count > 0),
  completed_task_count integer not null default 0 check (completed_task_count between 0 and task_count),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  created_at timestamptz not null default now()
);
create index project_roadmap_archives_project_created_idx
  on public.project_roadmap_archives(project_id, created_at desc);
create index project_roadmap_archives_owner_idx
  on public.project_roadmap_archives(owner_id);

alter table public.project_roadmap_archives enable row level security;
grant select, insert on public.project_roadmap_archives to authenticated;

create policy "Users can read their project roadmap archives"
on public.project_roadmap_archives for select to authenticated
using ((select auth.uid()) = owner_id and exists (
  select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())
));

create policy "Users can create immutable roadmap archives for their projects"
on public.project_roadmap_archives for insert to authenticated
with check ((select auth.uid()) = owner_id and exists (
  select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())
));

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
  if p_operation not in ('workflow', 'upload', 'delete', 'project_update', 'roadmap_reset') then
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
revoke all on function public.acquire_project_generation_lock(uuid, text) from public, anon;
grant execute on function public.acquire_project_generation_lock(uuid, text) to authenticated;

create or replace function public.reset_project_roadmap(
  p_project_id uuid,
  p_reason text default 'User requested a roadmap reset'
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_project public.projects%rowtype;
  v_roadmap public.project_analyses%rowtype;
  v_snapshot jsonb;
  v_archive_id uuid;
  v_task_count integer;
  v_completed_count integer;
  v_context_version integer;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if p_reason is null or char_length(trim(p_reason)) not between 1 and 500 then
    raise exception 'A reset reason between 1 and 500 characters is required';
  end if;

  select * into v_project from public.projects
  where id = p_project_id and owner_id = v_user and archived_at is null
  for update;
  if not found then raise exception 'Project not found or archived'; end if;

  if not exists (
    select 1 from public.project_generation_locks l
    where l.project_id = p_project_id and l.owner_id = v_user
      and l.operation = 'roadmap_reset' and l.expires_at > now()
  ) then raise exception 'An active roadmap reset lock is required'; end if;

  select * into v_roadmap from public.project_analyses
  where project_id = p_project_id and owner_id = v_user and kind = 'roadmap'
  order by version desc limit 1;
  if v_roadmap.id is null then raise exception 'No generated roadmap exists to reset'; end if;

  select count(*)::integer,
    count(*) filter (where status = 'completed')::integer
  into v_task_count, v_completed_count
  from public.project_tasks
  where project_id = p_project_id and owner_id = v_user;
  if v_task_count = 0 then raise exception 'No active implementation tasks exist to archive'; end if;

  select jsonb_build_object(
    'roadmap', to_jsonb(v_roadmap),
    'tasks', coalesce((
      select jsonb_agg(to_jsonb(t) order by t.position, t.created_at)
      from public.project_tasks t
      where t.project_id = p_project_id and t.owner_id = v_user
    ), '[]'::jsonb),
    'dependencies', coalesce((
      select jsonb_agg(to_jsonb(d) order by d.task_id, d.depends_on_task_id)
      from public.project_task_dependencies d
      join public.project_tasks t on t.id = d.task_id
      where t.project_id = p_project_id and t.owner_id = v_user
    ), '[]'::jsonb)
  ) into v_snapshot;

  insert into public.project_roadmap_archives(
    project_id, owner_id, roadmap_analysis_id, roadmap_version, context_version,
    reason, task_count, completed_task_count, snapshot
  ) values (
    p_project_id, v_user, v_roadmap.id, v_roadmap.version, v_project.context_version,
    trim(p_reason), v_task_count, v_completed_count, v_snapshot
  ) returning id into v_archive_id;

  -- Deleting active tasks also removes their dependency edges. The full immutable
  -- task rows, prompts, notes, evidence and edges are already in the archive snapshot.
  delete from public.project_tasks
  where project_id = p_project_id and owner_id = v_user;

  perform set_config('promptforger.context_mutation', 'on', true);
  update public.projects set
    context_version = context_version + 1,
    progress = 0,
    phase = 'Product discovery',
    status = 'planning'
  where id = p_project_id and owner_id = v_user
  returning context_version into v_context_version;

  insert into public.project_activity(project_id, owner_id, event_type, summary, details)
  values (
    p_project_id, v_user, 'roadmap_reset', 'Previous roadmap archived; project ready for revised planning',
    jsonb_build_object(
      'archive_id', v_archive_id,
      'roadmap_version', v_roadmap.version,
      'task_count', v_task_count,
      'completed_task_count', v_completed_count,
      'context_version', v_context_version,
      'reason', trim(p_reason)
    )
  );

  return jsonb_build_object(
    'archive_id', v_archive_id,
    'roadmap_version', v_roadmap.version,
    'task_count', v_task_count,
    'completed_task_count', v_completed_count,
    'context_version', v_context_version
  );
end;
$$;
revoke all on function public.reset_project_roadmap(uuid, text) from public, anon;
grant execute on function public.reset_project_roadmap(uuid, text) to authenticated;
