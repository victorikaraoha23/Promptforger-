-- Fix immutable-row locking, dependency retirement order, source integrity and cascade deletion.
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
    if tg_op = 'INSERT' and new.source_blueprint_id is not null then
      if auth.uid() is null or v_owner_id <> auth.uid() or not exists (
        select 1 from public.project_blueprints b
        join public.projects p on p.id = b.project_id
        where b.id = new.source_blueprint_id and b.project_id = v_project_id
          and b.owner_id = v_owner_id and p.owner_id = v_owner_id
          and p.archived_at is null and p.context_version = b.context_version
      ) or not exists (
        select 1 from public.project_generation_locks l
        where l.project_id = v_project_id and l.owner_id = v_owner_id
          and l.operation = 'workflow' and l.expires_at > now()
      ) then
        raise exception 'A current approved blueprint and active workflow lock are required';
      end if;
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
      if new.extracted_text is distinct from old.extracted_text then
        if not exists (select 1 from public.projects p where p.id = v_project_id and p.owner_id = v_owner_id and p.archived_at is null) then
          raise exception 'Project not found or archived';
        end if;
        if not exists (select 1 from public.project_generation_locks l where l.project_id = v_project_id and l.owner_id = v_owner_id
          and l.operation = 'workflow' and l.expires_at > now()) then
          raise exception 'An active workflow lock is required to refresh extracted source content';
        end if;
        if exists (select 1 from public.project_tasks t where t.project_id = v_project_id and t.owner_id = v_owner_id) then
          raise exception 'Source content is locked after roadmap generation';
        end if;
      end if;
      return new;
    end if;
    if tg_op = 'INSERT' and new.storage_path not like v_owner_id::text || '/' || v_project_id::text || '/%' then
      raise exception 'Invalid source storage path';
    end if;
  end if;

  if tg_op = 'DELETE' and not exists (select 1 from public.projects p where p.id = v_project_id) then
    return old;
  end if;
  if auth.uid() is null or v_owner_id <> auth.uid() then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.projects p where p.id = v_project_id and p.owner_id = v_owner_id and p.archived_at is null) then
    raise exception 'Project not found or archived';
  end if;
  if not exists (select 1 from public.project_generation_locks l
    where l.project_id = v_project_id and l.owner_id = v_owner_id
      and l.operation = v_operation and l.expires_at > now()) then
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
  if tg_table_name = 'requirements' and tg_op = 'INSERT' and new.source_blueprint_id is not null then
    return new;
  end if;
  if tg_op = 'DELETE' and not exists (select 1 from public.projects p where p.id = old.project_id) then
    return old;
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

create or replace function public.commit_blueprint_build_package(
  p_project_id uuid,
  p_blueprint_id uuid,
  p_discovery jsonb,
  p_architecture jsonb,
  p_roadmap jsonb,
  p_requirements jsonb,
  p_tasks jsonb,
  p_model text default null,
  p_input_tokens integer default null,
  p_output_tokens integer default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_project public.projects%rowtype;
  v_blueprint public.project_blueprints%rowtype;
  v_discovery public.project_analyses%rowtype;
  v_architecture public.project_analyses%rowtype;
  v_roadmap public.project_analyses%rowtype;
  v_task jsonb;
  v_requirement jsonb;
  v_task_ids jsonb := '{}'::jsonb;
  v_returned_task_ids jsonb := '[]'::jsonb;
  v_task_id uuid;
  v_dependency text;
  v_count integer;
  v_distinct_count integer;
  v_version integer;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if jsonb_typeof(p_discovery) <> 'object' or jsonb_typeof(p_architecture) <> 'object'
    or jsonb_typeof(p_roadmap) <> 'object' or jsonb_typeof(p_requirements) <> 'array'
    or jsonb_typeof(p_tasks) <> 'array' or jsonb_array_length(p_tasks) not between 4 and 40 then
    raise exception 'Build package payload is invalid';
  end if;

  select * into v_project from public.projects
  where id = p_project_id and owner_id = v_user and archived_at is null for update;
  if not found then raise exception 'Project not found or archived'; end if;
  if not exists (select 1 from public.project_generation_locks l where l.project_id = p_project_id
    and l.owner_id = v_user and l.operation = 'workflow' and l.expires_at > now()) then
    raise exception 'An active workflow lock is required';
  end if;
  select * into v_blueprint from public.project_blueprints b
  where b.id = p_blueprint_id and b.project_id = p_project_id and b.owner_id = v_user
    and b.context_version = v_project.context_version;
  if not found then raise exception 'Approved blueprint is stale or not found'; end if;
  if not exists (select 1 from public.project_consultation_turns t
    where t.id = v_blueprint.consultation_turn_id and t.status = 'ready_for_review'
      and t.proposal = v_blueprint.content and t.context_version = v_blueprint.context_version) then
    raise exception 'Approved blueprint integrity check failed';
  end if;
  if exists (select 1 from public.project_analyses a where a.project_id = p_project_id and a.source_blueprint_id = p_blueprint_id)
    or exists (select 1 from public.project_tasks t where t.project_id = p_project_id) then
    raise exception 'A build package or implementation roadmap already exists. Preserve the existing implementation history.';
  end if;
  if jsonb_array_length(p_requirements) > 40 then raise exception 'Too many generated requirements'; end if;
  select count(*), count(distinct task->>'key') into v_count, v_distinct_count
  from jsonb_array_elements(p_tasks) as item(task);
  if v_count <> v_distinct_count or exists (
    select 1 from jsonb_array_elements(p_tasks) item(task)
    where nullif(task->>'key','') is null or nullif(task->>'phase','') is null
      or nullif(task->>'title','') is null or nullif(task->>'description','') is null
      or jsonb_typeof(coalesce(task->'dependsOn','[]'::jsonb)) <> 'array'
  ) then raise exception 'Roadmap contains duplicate or incomplete tasks'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_tasks) item(task)
    cross join lateral jsonb_array_elements_text(coalesce(task->'dependsOn','[]'::jsonb)) dep(key)
    where dep.key = task->>'key' or not exists (
      select 1 from jsonb_array_elements(p_tasks) candidate(task2) where task2->>'key' = dep.key
    )
  ) then raise exception 'Roadmap contains an invalid task dependency'; end if;

  select coalesce(max(version),0)+1 into v_version from public.project_analyses
  where project_id = p_project_id and owner_id = v_user and kind = 'discovery';
  insert into public.project_analyses(project_id,owner_id,kind,version,content,answers,model,approved_at,source_blueprint_id)
  values (p_project_id,v_user,'discovery',v_version,p_discovery,'{}'::jsonb,p_model,now(),p_blueprint_id)
  returning * into v_discovery;

  select coalesce(max(version),0)+1 into v_version from public.project_analyses
  where project_id = p_project_id and owner_id = v_user and kind = 'architecture';
  insert into public.project_analyses(project_id,owner_id,kind,version,content,answers,source_version,model,approved_at,source_blueprint_id)
  values (p_project_id,v_user,'architecture',v_version,p_architecture,'{}'::jsonb,v_discovery.version,p_model,now(),p_blueprint_id)
  returning * into v_architecture;

  select coalesce(max(version),0)+1 into v_version from public.project_analyses
  where project_id = p_project_id and owner_id = v_user and kind = 'roadmap';
  insert into public.project_analyses(project_id,owner_id,kind,version,content,answers,source_version,model,input_tokens,output_tokens,source_blueprint_id)
  values (p_project_id,v_user,'roadmap',v_version,p_roadmap,'{}'::jsonb,v_architecture.version,p_model,p_input_tokens,p_output_tokens,p_blueprint_id)
  returning * into v_roadmap;

  for v_requirement in select value from jsonb_array_elements(p_requirements) loop
    insert into public.requirements(project_id,owner_id,title,description,category,priority,status,acceptance_criteria,position,source_blueprint_id)
    values (p_project_id,v_user,left(v_requirement->>'title',180),coalesce(v_requirement->>'description',''),
      coalesce(v_requirement->>'category','Functional'),coalesce(v_requirement->>'priority','Must'),'Approved',
      coalesce(v_requirement->>'acceptance_criteria',''),
      (select count(*)::integer from public.requirements r where r.project_id=p_project_id and r.owner_id=v_user),p_blueprint_id);
  end loop;

  for v_task in select value from jsonb_array_elements(p_tasks) loop
    insert into public.project_tasks(project_id,owner_id,task_key,phase,title,description,priority,acceptance_criteria,verification,prompt,position,status,source_blueprint_id)
    values (p_project_id,v_user,v_task->>'key',v_task->>'phase',v_task->>'title',v_task->>'description',v_task->>'priority',
      array(select jsonb_array_elements_text(coalesce(v_task->'acceptanceCriteria','[]'::jsonb))),
      coalesce(v_task->>'verification',''),coalesce(v_task->>'prompt',''),
      (select count(*)::integer from public.project_tasks t where t.project_id=p_project_id and t.owner_id=v_user),
      case when jsonb_array_length(coalesce(v_task->'dependsOn','[]'::jsonb))>0 then 'todo' else 'ready' end,p_blueprint_id)
    returning id into v_task_id;
    v_task_ids := v_task_ids || jsonb_build_object(v_task->>'key',v_task_id);
    v_returned_task_ids := v_returned_task_ids || jsonb_build_array(v_task_id);
  end loop;
  for v_task in select value from jsonb_array_elements(p_tasks) loop
    for v_dependency in select value from jsonb_array_elements_text(coalesce(v_task->'dependsOn','[]'::jsonb)) loop
      insert into public.project_task_dependencies(task_id,depends_on_task_id,owner_id)
      values ((v_task_ids->>(v_task->>'key'))::uuid,(v_task_ids->>v_dependency)::uuid,v_user);
    end loop;
  end loop;

  update public.projects set phase='Build package ready',status='planning',
    stack=array(select item->>'choice' from jsonb_array_elements(coalesce(p_architecture->'recommendedStack','[]'::jsonb)) as item)
  where id=p_project_id and owner_id=v_user;
  insert into public.project_activity(project_id,owner_id,event_type,summary,details)
  values (p_project_id,v_user,'blueprint_package_generated','Implementation package generated',
    jsonb_build_object('blueprint_id',p_blueprint_id,'blueprint_version',v_blueprint.version,
      'discovery_id',v_discovery.id,'architecture_id',v_architecture.id,'roadmap_id',v_roadmap.id,'task_count',jsonb_array_length(p_tasks)));

  return jsonb_build_object('blueprint_id',p_blueprint_id,'blueprint_version',v_blueprint.version,
    'discovery_id',v_discovery.id,'architecture_id',v_architecture.id,'roadmap_id',v_roadmap.id,
    'task_ids',v_returned_task_ids,'task_count',jsonb_array_length(p_tasks));
end;
$$;

revoke all on function public.commit_blueprint_build_package(uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,integer,integer) from public,anon;
grant execute on function public.commit_blueprint_build_package(uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,integer,integer) to authenticated;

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
    where id=p_proposal_id and project_id=p_project_id and owner_id=v_user;
  if not found then raise exception 'Change proposal not found'; end if;
  if exists (select 1 from public.project_blueprint_change_commits c where c.proposal_id=p_proposal_id) then
    raise exception 'This change proposal has already been approved';
  end if;
  select * into v_source from public.project_blueprints where id=v_proposal.source_blueprint_id
    and project_id=p_project_id and owner_id=v_user;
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
  for v_item in
    with recursive dependency_paths(prerequisite_id, dependent_id, depth) as (
      select d.depends_on_task_id, d.task_id, 1
      from public.project_task_dependencies d
      join public.project_tasks downstream on downstream.id = d.task_id
      where downstream.project_id = p_project_id and downstream.owner_id = v_user
      union all
      select paths.prerequisite_id, d.task_id, paths.depth + 1
      from dependency_paths paths
      join public.project_task_dependencies d on d.depends_on_task_id = paths.dependent_id
      where paths.depth < 300
    ), retirement_depth as (
      select prerequisite_id, max(depth) as depth from dependency_paths group by prerequisite_id
    )
    select changes.value
    from jsonb_array_elements(p_task_changes) changes(value)
    left join public.project_tasks task on task.project_id = p_project_id and task.owner_id = v_user and task.task_key = changes.value->>'taskKey'
    left join retirement_depth depth on depth.prerequisite_id = task.id
    where changes.value->>'action' in ('update','supersede')
    order by case when changes.value->>'action'='supersede' then coalesce(depth.depth,0) else -1 end asc
  loop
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
