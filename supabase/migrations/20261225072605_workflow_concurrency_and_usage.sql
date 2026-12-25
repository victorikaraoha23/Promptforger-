-- Serialize planning writes, reserve user-level AI usage, and make task transitions atomic.
create table public.project_generation_locks (
  project_id uuid primary key references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null
);
alter table public.project_generation_locks enable row level security;

create table public.generation_usage_reservations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index generation_usage_reservations_owner_created_idx
  on public.generation_usage_reservations(owner_id, created_at desc);
alter table public.generation_usage_reservations enable row level security;

grant select, insert, update, delete on public.project_generation_locks to authenticated;
grant select, insert on public.generation_usage_reservations to authenticated;

create policy "Users can manage their own project operation locks"
on public.project_generation_locks for all to authenticated
using (
  owner_id = (select auth.uid())
  and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid()))
)
with check (
  owner_id = (select auth.uid())
  and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid()))
);

create policy "Users can read their own generation reservations"
on public.generation_usage_reservations for select to authenticated
using (owner_id = (select auth.uid()));

create policy "Users can reserve their own generation usage"
on public.generation_usage_reservations for insert to authenticated
with check (owner_id = (select auth.uid()));

create or replace function public.acquire_project_generation_lock(p_project_id uuid)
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

  insert into public.project_generation_locks(project_id, owner_id, expires_at)
  values (p_project_id, v_user, now() + interval '3 minutes')
  on conflict (project_id) do update
    set owner_id = excluded.owner_id, expires_at = excluded.expires_at
    where public.project_generation_locks.expires_at < now()
  returning true into v_acquired;

  return coalesce(v_acquired, false);
end;
$$;

create or replace function public.release_project_generation_lock(p_project_id uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  delete from public.project_generation_locks
  where project_id = p_project_id and owner_id = auth.uid();
$$;

create or replace function public.reserve_generation_usage()
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_count integer;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_user::text, 0));
  select count(*)::integer into v_count
  from public.generation_usage_reservations
  where owner_id = v_user and created_at >= now() - interval '24 hours';
  if v_count >= 20 then return false; end if;
  insert into public.generation_usage_reservations(owner_id) values (v_user);
  return true;
end;
$$;

create or replace function public.update_project_task_atomic(
  p_project_id uuid,
  p_task_id uuid,
  p_status text default null,
  p_blocker text default null,
  p_notes text default null,
  p_evidence text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_task public.project_tasks%rowtype;
  v_total integer;
  v_completed integer;
  v_progress integer;
  v_phase text;
  v_project_status text;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if exists (
    select 1 from public.project_generation_locks
    where project_id = p_project_id and expires_at > now()
  ) then
    raise exception 'Another project operation is in progress';
  end if;
  if p_status is not null and p_status not in ('todo', 'ready', 'in_progress', 'blocked', 'completed') then
    raise exception 'Invalid task status';
  end if;
  if p_status = 'blocked' and nullif(trim(coalesce(p_blocker, '')), '') is null then
    raise exception 'Add a short reason before marking this task as blocked';
  end if;

  perform 1 from public.projects
  where id = p_project_id and owner_id = v_user and archived_at is null
  for update;
  if not found then raise exception 'Project not found or archived'; end if;

  select * into v_task from public.project_tasks
  where id = p_task_id and project_id = p_project_id and owner_id = v_user
  for update;
  if not found then raise exception 'Task not found'; end if;

  if p_status in ('ready', 'in_progress', 'completed') and exists (
    select 1
    from public.project_task_dependencies d
    join public.project_tasks prerequisite on prerequisite.id = d.depends_on_task_id
    where d.task_id = p_task_id and d.owner_id = v_user
      and prerequisite.project_id = p_project_id and prerequisite.status <> 'completed'
  ) then
    raise exception 'Complete the prerequisite tasks before moving this task forward';
  end if;

  if p_status is not null and p_status <> 'completed' then
    if exists (
      with recursive descendants(id) as (
        select d.task_id from public.project_task_dependencies d
        where d.depends_on_task_id = p_task_id and d.owner_id = v_user
        union
        select d.task_id from public.project_task_dependencies d
        join descendants x on x.id = d.depends_on_task_id
        where d.owner_id = v_user
      )
      select 1 from descendants x
      join public.project_tasks t on t.id = x.id
      where t.project_id = p_project_id and t.owner_id = v_user
        and t.status in ('in_progress', 'completed')
    ) then
      raise exception 'A downstream task has started or completed. Reset downstream work first';
    end if;
  end if;

  update public.project_tasks
  set status = coalesce(p_status, status),
      blocker = case
        when p_status is null then coalesce(p_blocker, blocker)
        when p_status = 'blocked' then coalesce(p_blocker, blocker)
        else ''
      end,
      notes = coalesce(p_notes, notes),
      evidence = coalesce(p_evidence, evidence)
  where id = p_task_id and project_id = p_project_id and owner_id = v_user
  returning * into v_task;

  if p_status is not null and p_status <> 'completed' then
    with recursive descendants(id) as (
      select d.task_id from public.project_task_dependencies d
      where d.depends_on_task_id = p_task_id and d.owner_id = v_user
      union
      select d.task_id from public.project_task_dependencies d
      join descendants x on x.id = d.depends_on_task_id
      where d.owner_id = v_user
    )
    update public.project_tasks t set status = 'todo'
    where t.id in (select id from descendants) and t.project_id = p_project_id
      and t.owner_id = v_user and t.status = 'ready';
  end if;

  if p_status = 'completed' then
    update public.project_tasks t set status = 'ready'
    where t.project_id = p_project_id and t.owner_id = v_user and t.status = 'todo'
      and exists (select 1 from public.project_task_dependencies d where d.task_id = t.id)
      and not exists (
        select 1 from public.project_task_dependencies d
        join public.project_tasks prerequisite on prerequisite.id = d.depends_on_task_id
        where d.task_id = t.id and prerequisite.status <> 'completed'
      );
  end if;

  select count(*)::integer,
         count(*) filter (where status = 'completed')::integer,
         (array_agg(phase order by position) filter (where status <> 'completed'))[1]
  into v_total, v_completed, v_phase
  from public.project_tasks where project_id = p_project_id and owner_id = v_user;
  v_progress := case when v_total = 0 then 0 else round(v_completed * 100.0 / v_total)::integer end;
  v_project_status := case
    when v_total > 0 and v_completed = v_total then 'completed'
    when exists (select 1 from public.project_tasks where project_id = p_project_id and owner_id = v_user and status in ('in_progress', 'completed')) then 'building'
    else 'planning'
  end;

  update public.projects
  set progress = v_progress,
      phase = coalesce(v_phase, case when v_total > 0 then 'Completed' else 'Project discovery' end),
      status = v_project_status
  where id = p_project_id and owner_id = v_user;

  return jsonb_build_object(
    'task', to_jsonb(v_task),
    'progress', v_progress,
    'completedTasks', v_completed,
    'totalTasks', v_total
  );
end;
$$;

revoke all on public.project_generation_locks from anon, authenticated;
revoke all on public.generation_usage_reservations from anon, authenticated;
revoke all on function public.acquire_project_generation_lock(uuid) from public;
revoke all on function public.release_project_generation_lock(uuid) from public;
revoke all on function public.reserve_generation_usage() from public;
revoke all on function public.update_project_task_atomic(uuid, uuid, text, text, text, text) from public;
grant execute on function public.acquire_project_generation_lock(uuid) to authenticated;
grant execute on function public.release_project_generation_lock(uuid) to authenticated;
grant execute on function public.reserve_generation_usage() to authenticated;
grant execute on function public.update_project_task_atomic(uuid, uuid, text, text, text, text) to authenticated;
