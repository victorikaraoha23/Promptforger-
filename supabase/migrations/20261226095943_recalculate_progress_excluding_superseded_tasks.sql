-- Superseded implementation tasks remain historical records, not active roadmap work.
create or replace function public.sync_project_progress_from_tasks()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_project_id uuid;
  v_owner_id uuid;
  v_total integer;
  v_completed integer;
  v_phase text;
  v_status text;
begin
  if tg_op = 'DELETE' then
    v_project_id := old.project_id;
    v_owner_id := old.owner_id;
  else
    v_project_id := new.project_id;
    v_owner_id := new.owner_id;
  end if;
  if not exists (select 1 from public.projects p where p.id=v_project_id and p.owner_id=v_owner_id and p.archived_at is null) then
    if tg_op='DELETE' then return old; else return new; end if;
  end if;
  select count(*) filter (where status <> 'superseded')::integer,
    count(*) filter (where status = 'completed')::integer,
    (array_agg(phase order by position) filter (where status not in ('completed','superseded')))[1]
  into v_total,v_completed,v_phase
  from public.project_tasks where project_id=v_project_id and owner_id=v_owner_id;
  v_status := case
    when v_total > 0 and v_completed = v_total then 'completed'
    when exists (select 1 from public.project_tasks where project_id=v_project_id and owner_id=v_owner_id and status in ('in_progress','completed')) then 'building'
    else 'planning'
  end;
  update public.projects set progress=case when v_total=0 then 0 else round(v_completed*100.0/v_total)::integer end,
    phase=coalesce(v_phase,case
      when v_total>0 then 'Completed'
      when exists (select 1 from public.project_tasks where project_id=v_project_id and owner_id=v_owner_id and status='superseded') then 'Scope review'
      else 'Project discovery' end),
    status=v_status
  where id=v_project_id and owner_id=v_owner_id and archived_at is null;
  if tg_op='DELETE' then return old; else return new; end if;
end;
$$;
create trigger project_tasks_sync_project_progress
after insert or delete or update of status on public.project_tasks
for each row execute function public.sync_project_progress_from_tasks();

-- Keep the task-status RPC's own progress calculation aligned with the trigger.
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
  if exists (select 1 from public.project_generation_locks where project_id=p_project_id and expires_at>now()) then
    raise exception 'Another project operation is in progress';
  end if;
  if p_status is not null and p_status not in ('todo','ready','in_progress','blocked','completed') then
    raise exception 'Invalid task status';
  end if;
  if p_status='blocked' and nullif(trim(coalesce(p_blocker,'')),'') is null then
    raise exception 'Add a short reason before marking this task as blocked';
  end if;
  perform 1 from public.projects where id=p_project_id and owner_id=v_user and archived_at is null for update;
  if not found then raise exception 'Project not found or archived'; end if;
  select * into v_task from public.project_tasks
    where id=p_task_id and project_id=p_project_id and owner_id=v_user for update;
  if not found then raise exception 'Task not found'; end if;
  if p_status in ('ready','in_progress','completed') and exists (
    select 1 from public.project_task_dependencies d
    join public.project_tasks prerequisite on prerequisite.id=d.depends_on_task_id
    where d.task_id=p_task_id and d.owner_id=v_user and prerequisite.project_id=p_project_id and prerequisite.status<>'completed'
  ) then raise exception 'Complete the prerequisite tasks before moving this task forward'; end if;
  if p_status is not null and p_status<>'completed' and exists (
    with recursive descendants(id) as (
      select d.task_id from public.project_task_dependencies d where d.depends_on_task_id=p_task_id and d.owner_id=v_user
      union
      select d.task_id from public.project_task_dependencies d join descendants x on x.id=d.depends_on_task_id where d.owner_id=v_user
    )
    select 1 from descendants x join public.project_tasks t on t.id=x.id
    where t.project_id=p_project_id and t.owner_id=v_user and t.status in ('in_progress','completed')
  ) then raise exception 'A downstream task has started or completed. Reset downstream work first'; end if;
  update public.project_tasks
  set status=coalesce(p_status,status),
    blocker=case when p_status is null then coalesce(p_blocker,blocker) when p_status='blocked' then coalesce(p_blocker,blocker) else '' end,
    notes=coalesce(p_notes,notes),evidence=coalesce(p_evidence,evidence)
  where id=p_task_id and project_id=p_project_id and owner_id=v_user returning * into v_task;
  if p_status is not null and p_status<>'completed' then
    with recursive descendants(id) as (
      select d.task_id from public.project_task_dependencies d where d.depends_on_task_id=p_task_id and d.owner_id=v_user
      union
      select d.task_id from public.project_task_dependencies d join descendants x on x.id=d.depends_on_task_id where d.owner_id=v_user
    )
    update public.project_tasks t set status='todo'
    where t.id in (select id from descendants) and t.project_id=p_project_id and t.owner_id=v_user and t.status='ready';
  end if;
  if p_status='completed' then
    update public.project_tasks t set status='ready'
    where t.project_id=p_project_id and t.owner_id=v_user and t.status='todo'
      and exists (select 1 from public.project_task_dependencies d where d.task_id=t.id)
      and not exists (
        select 1 from public.project_task_dependencies d
        join public.project_tasks prerequisite on prerequisite.id=d.depends_on_task_id
        where d.task_id=t.id and prerequisite.status<>'completed'
      );
  end if;
  select count(*) filter (where status<>'superseded')::integer,
    count(*) filter (where status='completed')::integer,
    (array_agg(phase order by position) filter (where status not in ('completed','superseded')))[1]
  into v_total,v_completed,v_phase
  from public.project_tasks where project_id=p_project_id and owner_id=v_user;
  v_progress:=case when v_total=0 then 0 else round(v_completed*100.0/v_total)::integer end;
  v_project_status:=case
    when v_total>0 and v_completed=v_total then 'completed'
    when exists (select 1 from public.project_tasks where project_id=p_project_id and owner_id=v_user and status in ('in_progress','completed')) then 'building'
    else 'planning' end;
  update public.projects set progress=v_progress,
    phase=coalesce(v_phase,case when v_total>0 then 'Completed' when exists (
      select 1 from public.project_tasks where project_id=p_project_id and owner_id=v_user and status='superseded'
    ) then 'Scope review' else 'Project discovery' end),
    status=v_project_status
  where id=p_project_id and owner_id=v_user;
  return jsonb_build_object('task',to_jsonb(v_task),'progress',v_progress,'completedTasks',v_completed,'totalTasks',v_total);
end;
$$;
revoke all on function public.sync_project_progress_from_tasks() from public, anon;
