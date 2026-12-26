-- Commit an approved change-impact proposal without destroying implementation history.
alter table public.project_consultation_turns drop constraint if exists project_consultation_turns_turn_number_check;
alter table public.project_consultation_turns add constraint project_consultation_turns_turn_number_check check (turn_number > 0);
alter table public.project_tasks drop constraint if exists project_tasks_status_check;
alter table public.project_tasks add constraint project_tasks_status_check
  check (status in ('todo', 'ready', 'in_progress', 'blocked', 'completed', 'superseded'));
alter table public.requirements drop constraint if exists requirements_status_check;
alter table public.requirements add constraint requirements_status_check
  check (status in ('Draft', 'Needs review', 'Approved', 'Superseded'));

create table public.project_blueprint_change_commits (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  proposal_id uuid not null unique references public.project_blueprint_change_proposals(id) on delete restrict,
  source_blueprint_id uuid not null references public.project_blueprints(id) on delete restrict,
  approved_blueprint_id uuid not null unique references public.project_blueprints(id) on delete restrict,
  consultation_turn_id uuid not null unique references public.project_consultation_turns(id) on delete restrict,
  task_changes_count integer not null default 0,
  requirement_changes_count integer not null default 0,
  created_at timestamptz not null default now()
);
create table public.project_task_revisions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid not null references public.project_tasks(id) on delete cascade,
  change_commit_id uuid not null references public.project_blueprint_change_commits(id) on delete cascade,
  before_state jsonb not null,
  created_at timestamptz not null default now()
);
create table public.project_requirement_revisions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  requirement_id uuid not null references public.requirements(id) on delete cascade,
  change_commit_id uuid not null references public.project_blueprint_change_commits(id) on delete cascade,
  before_state jsonb not null,
  created_at timestamptz not null default now()
);
create index project_blueprint_change_commits_project_idx
  on public.project_blueprint_change_commits(owner_id, project_id, created_at desc);
create index project_task_revisions_task_idx
  on public.project_task_revisions(task_id, created_at desc);
create index project_requirement_revisions_requirement_idx
  on public.project_requirement_revisions(requirement_id, created_at desc);

alter table public.project_blueprint_change_commits enable row level security;
alter table public.project_task_revisions enable row level security;
alter table public.project_requirement_revisions enable row level security;
revoke all on public.project_blueprint_change_commits, public.project_task_revisions, public.project_requirement_revisions from anon, public;
grant select, insert on public.project_blueprint_change_commits to authenticated;
grant select, insert on public.project_task_revisions, public.project_requirement_revisions to authenticated;
create policy "Owners can read change commits" on public.project_blueprint_change_commits
for select to authenticated using ((select auth.uid()) = owner_id);
create policy "Owners can create change commits under lock" on public.project_blueprint_change_commits
for insert to authenticated with check ((select auth.uid()) = owner_id and exists (
  select 1 from public.projects p where p.id = project_blueprint_change_commits.project_id and p.owner_id = (select auth.uid()) and p.archived_at is null
) and exists (select 1 from public.project_generation_locks l where l.project_id = project_blueprint_change_commits.project_id
  and l.owner_id = (select auth.uid()) and l.operation = 'workflow' and l.expires_at > now()));
create policy "Owners can read task revisions" on public.project_task_revisions
for select to authenticated using ((select auth.uid()) = owner_id);
create policy "Owners can create task revisions under lock" on public.project_task_revisions
for insert to authenticated with check ((select auth.uid()) = owner_id and exists (
  select 1 from public.project_generation_locks l where l.project_id = project_task_revisions.project_id
  and l.owner_id = (select auth.uid()) and l.operation = 'workflow' and l.expires_at > now()
) and exists (select 1 from public.project_tasks t where t.id = project_task_revisions.task_id and t.project_id = project_task_revisions.project_id and t.owner_id = project_task_revisions.owner_id));
create policy "Owners can read requirement revisions" on public.project_requirement_revisions
for select to authenticated using ((select auth.uid()) = owner_id);
create policy "Owners can create requirement revisions under lock" on public.project_requirement_revisions
for insert to authenticated with check ((select auth.uid()) = owner_id and exists (
  select 1 from public.project_generation_locks l where l.project_id = project_requirement_revisions.project_id
  and l.owner_id = (select auth.uid()) and l.operation = 'workflow' and l.expires_at > now()
) and exists (select 1 from public.requirements r where r.id = project_requirement_revisions.requirement_id and r.project_id = project_requirement_revisions.project_id and r.owner_id = project_requirement_revisions.owner_id));

-- Blueprint-derived requirement updates are allowed only under a current blueprint and workflow lock.
create or replace function public.guard_project_input_mutation()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_project_id uuid;
  v_owner_id uuid;
  v_operation text;
begin
  if tg_table_name = 'requirements' then
    v_project_id := case when tg_op = 'DELETE' then old.project_id else new.project_id end;
    v_owner_id := case when tg_op = 'DELETE' then old.owner_id else new.owner_id end;
    if tg_op = 'UPDATE' and (new.project_id <> old.project_id or new.owner_id <> old.owner_id) then
      raise exception 'Requirements cannot be moved between projects or owners';
    end if;
    if tg_op in ('INSERT','UPDATE') and new.source_blueprint_id is not null then
      if auth.uid() is null or v_owner_id <> auth.uid() or not exists (
        select 1 from public.project_blueprints b join public.projects p on p.id = b.project_id
        where b.id = new.source_blueprint_id and b.project_id = v_project_id and b.owner_id = v_owner_id
          and p.owner_id = v_owner_id and p.archived_at is null and p.context_version = b.context_version
      ) or not exists (
        select 1 from public.project_generation_locks l where l.project_id = v_project_id
          and l.owner_id = v_owner_id and l.operation = 'workflow' and l.expires_at > now()
      ) then raise exception 'A current approved blueprint and active workflow lock are required'; end if;
      return new;
    end if;
    v_operation := 'project_update';
  else
    v_project_id := case when tg_op = 'DELETE' then old.project_id else new.project_id end;
    v_owner_id := case when tg_op = 'DELETE' then old.owner_id else new.owner_id end;
    v_operation := 'upload';
    if tg_op = 'UPDATE' then
      if new.project_id <> old.project_id or new.owner_id <> old.owner_id
        or new.storage_path <> old.storage_path or new.file_name <> old.file_name
        or new.mime_type <> old.mime_type or new.size_bytes <> old.size_bytes then
        raise exception 'Source file identity is immutable; remove it and upload a replacement';
      end if;
      return new;
    end if;
    if tg_op = 'INSERT' and new.storage_path not like v_owner_id::text || '/' || v_project_id::text || '/%' then
      raise exception 'Invalid source storage path';
    end if;
  end if;
  if auth.uid() is null or v_owner_id <> auth.uid() then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.projects p where p.id = v_project_id and p.owner_id = v_owner_id and p.archived_at is null) then
    raise exception 'Project not found or archived';
  end if;
  if not exists (select 1 from public.project_generation_locks l where l.project_id = v_project_id
    and l.owner_id = v_owner_id and l.operation = v_operation and l.expires_at > now()) then
    raise exception 'An active project input mutation lock is required';
  end if;
  if exists (select 1 from public.project_tasks t where t.project_id = v_project_id and t.owner_id = v_owner_id) then
    raise exception 'Project inputs are locked after roadmap generation. Create a new project to change the implementation scope.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function public.bump_project_context_after_input_mutation()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_project_id uuid;
  v_owner_id uuid;
  v_event text;
  v_summary text;
  v_details jsonb;
  v_version integer;
begin
  if tg_table_name = 'requirements' and tg_op in ('INSERT','UPDATE') and new.source_blueprint_id is not null then
    return new;
  end if;
  if tg_table_name = 'requirements' then
    v_project_id := case when tg_op = 'DELETE' then old.project_id else new.project_id end;
    v_owner_id := case when tg_op = 'DELETE' then old.owner_id else new.owner_id end;
    v_event := case when tg_op = 'INSERT' then 'requirement_added' when tg_op = 'UPDATE' then 'requirement_updated' else 'requirement_removed' end;
    v_summary := case when tg_op = 'INSERT' then 'Requirement added' when tg_op = 'UPDATE' then 'Requirement updated' else 'Requirement removed' end;
    v_details := jsonb_build_object('requirement_id', case when tg_op = 'DELETE' then old.id else new.id end,
      'title', case when tg_op = 'DELETE' then old.title else new.title end);
  else
    v_project_id := case when tg_op = 'DELETE' then old.project_id else new.project_id end;
    v_owner_id := case when tg_op = 'DELETE' then old.owner_id else new.owner_id end;
    v_event := case when tg_op = 'INSERT' then 'source_file_added' else 'source_file_removed' end;
    v_summary := case when tg_op = 'INSERT' then 'Source file added' else 'Source file removed' end;
    v_details := jsonb_build_object('file_id', case when tg_op = 'DELETE' then old.id else new.id end,
      'file_name', case when tg_op = 'DELETE' then old.file_name else new.file_name end);
  end if;
  update public.projects set context_version = context_version + 1
    where id = v_project_id and owner_id = v_owner_id returning context_version into v_version;
  insert into public.project_activity(project_id, owner_id, event_type, summary, details)
    values (v_project_id, v_owner_id, v_event, v_summary, v_details || jsonb_build_object('context_version', v_version));
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function public.commit_blueprint_change(
  p_project_id uuid,
  p_proposal_id uuid,
  p_blueprint_content jsonb,
  p_task_changes jsonb,
  p_requirement_changes jsonb,
  p_discovery jsonb,
  p_architecture jsonb,
  p_roadmap jsonb,
  p_assistant_message text,
  p_model text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_project public.projects%rowtype;
  v_proposal public.project_blueprint_change_proposals%rowtype;
  v_source public.project_blueprints%rowtype;
  v_turn_id uuid;
  v_blueprint_id uuid;
  v_blueprint_version integer;
  v_commit_id uuid;
  v_item jsonb;
  v_task public.project_tasks%rowtype;
  v_requirement public.requirements%rowtype;
  v_task_id uuid;
  v_version integer;
  v_key text;
  v_dep text;
  v_count integer := 0;
  v_req_count integer := 0;
  v_cycle boolean := false;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if jsonb_typeof(p_blueprint_content) <> 'object' or jsonb_typeof(p_discovery) <> 'object'
    or jsonb_typeof(p_architecture) <> 'object' or jsonb_typeof(p_roadmap) <> 'object'
    or jsonb_typeof(p_task_changes) <> 'array'
    or jsonb_array_length(p_task_changes) > 60 or jsonb_typeof(p_requirement_changes) <> 'array'
    or jsonb_array_length(p_requirement_changes) > 60 or char_length(trim(p_assistant_message)) < 10 then
    raise exception 'Change approval payload is invalid';
  end if;
  select * into v_project from public.projects where id=p_project_id and owner_id=v_user and archived_at is null for update;
  if not found then raise exception 'Project not found or archived'; end if;
  if not exists (select 1 from public.project_generation_locks l where l.project_id=p_project_id
    and l.owner_id=v_user and l.operation='workflow' and l.expires_at>now()) then raise exception 'An active workflow lock is required'; end if;
  select * into v_proposal from public.project_blueprint_change_proposals
    where id=p_proposal_id and project_id=p_project_id and owner_id=v_user for update;
  if not found then raise exception 'Change proposal not found'; end if;
  if exists (select 1 from public.project_blueprint_change_commits c where c.proposal_id=p_proposal_id) then
    raise exception 'This change proposal has already been approved';
  end if;
  select * into v_source from public.project_blueprints where id=v_proposal.source_blueprint_id
    and project_id=p_project_id and owner_id=v_user for update;
  if not found or v_source.version <> (select max(version) from public.project_blueprints where project_id=p_project_id and owner_id=v_user)
    or v_source.version <> v_proposal.source_blueprint_version or v_source.context_version <> v_project.context_version then
    raise exception 'The approved blueprint changed since this assessment. Create a fresh impact assessment.';
  end if;
  if (v_proposal.project_snapshot->>'contextVersion')::integer <> v_project.context_version then
    raise exception 'The project brief changed since this assessment. Create a fresh impact assessment.';
  end if;
  if (select count(*) from public.project_tasks where project_id=p_project_id and owner_id=v_user)
    <> jsonb_array_length(coalesce(v_proposal.project_snapshot->'taskKeys','[]'::jsonb)) then
    raise exception 'Implementation tasks changed since this assessment. Create a fresh impact assessment.';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(coalesce(v_proposal.project_snapshot->'taskKeys','[]'::jsonb))
      as snap(task_key text,status text)
    left join public.project_tasks t on t.project_id=p_project_id and t.owner_id=v_user and t.task_key=snap.task_key
    where t.id is null or t.status <> snap.status
  ) then raise exception 'Implementation task status changed since this assessment. Create a fresh impact assessment.'; end if;

  insert into public.project_consultation_turns(project_id,owner_id,turn_number,context_version,user_message,assistant_message,proposal,status,model)
  values (p_project_id,v_user,
    (select coalesce(max(turn_number),0)+1 from public.project_consultation_turns where project_id=p_project_id and owner_id=v_user),
    v_project.context_version,v_proposal.request,p_assistant_message,p_blueprint_content,'ready_for_review',p_model)
  returning id into v_turn_id;
  select coalesce(max(version),0)+1 into v_blueprint_version from public.project_blueprints where project_id=p_project_id and owner_id=v_user;
  insert into public.project_blueprints(project_id,owner_id,version,context_version,consultation_turn_id,content)
  values (p_project_id,v_user,v_blueprint_version,v_project.context_version,v_turn_id,p_blueprint_content)
  returning id into v_blueprint_id;
  insert into public.project_blueprint_change_commits(project_id,owner_id,proposal_id,source_blueprint_id,approved_blueprint_id,consultation_turn_id,task_changes_count,requirement_changes_count)
  values (p_project_id,v_user,p_proposal_id,v_source.id,v_blueprint_id,v_turn_id,
    jsonb_array_length(p_task_changes),jsonb_array_length(p_requirement_changes))
  returning id into v_commit_id;

  select coalesce(max(version),0)+1 into v_version from public.project_analyses where project_id=p_project_id and owner_id=v_user and kind='discovery';
  insert into public.project_analyses(project_id,owner_id,kind,version,content,answers,approved_at,source_blueprint_id)
    values(p_project_id,v_user,'discovery',v_version,p_discovery,'{}'::jsonb,now(),v_blueprint_id);
  select coalesce(max(version),0)+1 into v_version from public.project_analyses where project_id=p_project_id and owner_id=v_user and kind='architecture';
  insert into public.project_analyses(project_id,owner_id,kind,version,content,answers,source_version,approved_at,source_blueprint_id)
    values(p_project_id,v_user,'architecture',v_version,p_architecture,'{}'::jsonb,v_version-1,now(),v_blueprint_id);
  select coalesce(max(version),0)+1 into v_version from public.project_analyses where project_id=p_project_id and owner_id=v_user and kind='roadmap';
  insert into public.project_analyses(project_id,owner_id,kind,version,content,answers,source_version,approved_at,source_blueprint_id)
    values(p_project_id,v_user,'roadmap',v_version,p_roadmap,'{}'::jsonb,v_version-1,now(),v_blueprint_id);

  -- Requirement history is snapshotted before any mutation.
  for v_item in select value from jsonb_array_elements(p_requirement_changes) loop
    if v_item->>'action'='add' then
      insert into public.requirements(project_id,owner_id,title,description,category,priority,status,acceptance_criteria,position,source_blueprint_id)
      values (p_project_id,v_user,left(v_item->>'title',180),coalesce(v_item->>'description',''),
        coalesce(v_item->>'category','Functional'),coalesce(v_item->>'priority','Must'),'Approved',
        coalesce(v_item->>'acceptanceCriteria',''),(select coalesce(max(position),-1)+1 from public.requirements where project_id=p_project_id),v_blueprint_id);
    elsif v_item->>'action' in ('update','supersede') then
      select * into v_requirement from public.requirements where id=(v_item->>'requirementId')::uuid
        and project_id=p_project_id and owner_id=v_user for update;
      if not found then raise exception 'Requirement to change was not found'; end if;
      if v_requirement.status='Superseded' then raise exception 'Requirement was already superseded'; end if;
      insert into public.project_requirement_revisions(project_id,owner_id,requirement_id,change_commit_id,before_state)
      values (p_project_id,v_user,v_requirement.id,v_commit_id,to_jsonb(v_requirement));
      if v_item->>'action'='supersede' then
        update public.requirements set status='Superseded',source_blueprint_id=v_blueprint_id where id=v_requirement.id;
      else
        update public.requirements set title=left(v_item->>'title',180),description=v_item->>'description',
          category=v_item->>'category',priority=v_item->>'priority',acceptance_criteria=v_item->>'acceptanceCriteria',
          status='Approved',source_blueprint_id=v_blueprint_id where id=v_requirement.id;
      end if;
    else raise exception 'Unknown requirement change action'; end if;
    v_req_count := v_req_count+1;
  end loop;

  -- Add all new task rows first so dependencies may refer to any added task in this same change.
  for v_item in select value from jsonb_array_elements(p_task_changes) where value->>'action'='add' loop
    if exists(select 1 from public.project_tasks where project_id=p_project_id and task_key=v_item->>'key') then
      raise exception 'New task key already exists'; end if;
    if v_item->>'key' !~ '^[a-z0-9-]{2,40}$' then raise exception 'New task key is invalid'; end if;
    insert into public.project_tasks(project_id,owner_id,task_key,phase,title,description,priority,acceptance_criteria,verification,prompt,position,status,source_blueprint_id)
    values(p_project_id,v_user,v_item->>'key',v_item->>'phase',v_item->>'title',v_item->>'description',v_item->>'priority',
      array(select jsonb_array_elements_text(coalesce(v_item->'acceptanceCriteria','[]'::jsonb))),
      v_item->>'verification',v_item->>'prompt',(select coalesce(max(position),-1)+1 from public.project_tasks where project_id=p_project_id),
      'todo',v_blueprint_id);
    v_count := v_count+1;
  end loop;

  -- Existing task records are revisioned before edits. In-progress and completed work is immutable.
  for v_item in select value from jsonb_array_elements(p_task_changes) where value->>'action' in ('update','supersede') loop
    select * into v_task from public.project_tasks where project_id=p_project_id and owner_id=v_user and task_key=v_item->>'taskKey' for update;
    if not found then raise exception 'Task to change was not found'; end if;
    if v_task.status in ('completed','in_progress','superseded') then
      raise exception 'Completed and in-progress tasks cannot be changed automatically';
    end if;
    insert into public.project_task_revisions(project_id,owner_id,task_id,change_commit_id,before_state)
    values(p_project_id,v_user,v_task.id,v_commit_id,to_jsonb(v_task));
    if v_item->>'action'='supersede' then
      update public.project_tasks set status='superseded',blocker='',notes=concat_ws(E'\n',nullif(notes,''),'Superseded by approved blueprint change: '||left(coalesce(v_item->>'reason','scope changed'),500)),
        source_blueprint_id=v_blueprint_id where id=v_task.id;
    else
      update public.project_tasks set title=v_item->>'title',description=v_item->>'description',priority=v_item->>'priority',
        acceptance_criteria=array(select jsonb_array_elements_text(coalesce(v_item->'acceptanceCriteria','[]'::jsonb))),
        verification=v_item->>'verification',prompt=v_item->>'prompt',source_blueprint_id=v_blueprint_id where id=v_task.id;
    end if;
    v_count := v_count+1;
  end loop;

  -- New task dependencies are added only after every new task row exists.
  for v_item in select value from jsonb_array_elements(p_task_changes) where value->>'action'='add' loop
    for v_dep in select jsonb_array_elements_text(coalesce(v_item->'dependsOn','[]'::jsonb)) loop
      select id into v_task_id from public.project_tasks where project_id=p_project_id and owner_id=v_user and task_key=v_dep and status<>'superseded';
      if not found then raise exception 'New task dependency does not exist or is superseded'; end if;
      insert into public.project_task_dependencies(task_id,depends_on_task_id,owner_id)
      values ((select id from public.project_tasks where project_id=p_project_id and owner_id=v_user and task_key=v_item->>'key'),v_task_id,v_user);
    end loop;
  end loop;

  -- Reject dependency cycles across the complete active task graph.
  with recursive edges(task_id,depends_on_task_id) as (
    select d.task_id,d.depends_on_task_id from public.project_task_dependencies d
    join public.project_tasks t on t.id=d.task_id where t.project_id=p_project_id and t.status<>'superseded'
  ), reachable(start_id,current_id) as (
    select task_id,depends_on_task_id from edges
    union
    select r.start_id,e.depends_on_task_id from reachable r join edges e on e.task_id=r.current_id
  ) select exists(select 1 from reachable where start_id=current_id) into v_cycle;
  if v_cycle then raise exception 'Change creates a task dependency cycle'; end if;

  update public.projects set stack=array(select item->>'choice' from jsonb_array_elements(coalesce(p_blueprint_content->'architecture'->'stack','[]'::jsonb)) item) where id=p_project_id and owner_id=v_user;
  insert into public.project_activity(project_id,owner_id,event_type,summary,details)
  values(p_project_id,v_user,'blueprint_change_approved','Blueprint change approved',
    jsonb_build_object('proposal_id',p_proposal_id,'source_blueprint_version',v_source.version,
      'approved_blueprint_id',v_blueprint_id,'approved_blueprint_version',v_blueprint_version,
      'task_changes',v_count,'requirement_changes',v_req_count));
  return jsonb_build_object('commit_id',v_commit_id,'blueprint_id',v_blueprint_id,'blueprint_version',v_blueprint_version,
    'task_changes',v_count,'requirement_changes',v_req_count);
end;
$$;

revoke all on function public.commit_blueprint_change(uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,text,text) from public, anon;
grant execute on function public.commit_blueprint_change(uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,text,text) to authenticated;
