-- Link every generated implementation artifact to the immutable blueprint that produced it.
alter table public.project_analyses
  add column if not exists source_blueprint_id uuid references public.project_blueprints(id) on delete restrict;
alter table public.project_tasks
  add column if not exists source_blueprint_id uuid references public.project_blueprints(id) on delete restrict;
alter table public.requirements
  add column if not exists source_blueprint_id uuid references public.project_blueprints(id) on delete restrict;

create index if not exists project_analyses_source_blueprint_idx on public.project_analyses(source_blueprint_id);
create index if not exists project_tasks_source_blueprint_idx on public.project_tasks(source_blueprint_id);
create index if not exists requirements_source_blueprint_idx on public.requirements(source_blueprint_id);

-- Blueprint-derived requirements are written inside the atomic package transaction.
-- They are validated against the approved blueprint and do not bump context_version.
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
    and b.context_version = v_project.context_version for update;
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
