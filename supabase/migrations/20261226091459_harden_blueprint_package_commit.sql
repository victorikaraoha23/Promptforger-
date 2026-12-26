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
  v_cycle boolean := false;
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
  if v_blueprint.version <> (select max(b.version) from public.project_blueprints b where b.project_id=p_project_id and b.owner_id=v_user) then
    raise exception 'Only the latest approved blueprint can generate the build package';
  end if;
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
      or not exists (select 1 from jsonb_array_elements(coalesce(p_roadmap->'phases','[]'::jsonb)) phase where phase->>'title'=task->>'phase')
      or jsonb_typeof(coalesce(task->'dependsOn','[]'::jsonb)) <> 'array'
  ) then raise exception 'Roadmap contains duplicate or incomplete tasks'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_tasks) item(task)
    cross join lateral jsonb_array_elements_text(coalesce(task->'dependsOn','[]'::jsonb)) dep(key)
    where dep.key = task->>'key' or not exists (
      select 1 from jsonb_array_elements(p_tasks) candidate(task2) where task2->>'key' = dep.key
    )
  ) then raise exception 'Roadmap contains an invalid task dependency'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_tasks) item(task)
    cross join lateral jsonb_array_elements_text(coalesce(task->'dependsOn','[]'::jsonb)) dep(key)
    group by task->>'key',dep.key having count(*)>1
  ) then raise exception 'Roadmap contains duplicate task dependencies'; end if;
  with recursive edges(task_key,dependency_key) as (
    select task->>'key',dep.key from jsonb_array_elements(p_tasks) item(task)
    cross join lateral jsonb_array_elements_text(coalesce(task->'dependsOn','[]'::jsonb)) dep(key)
  ), reachable(start_key,current_key) as (
    select task_key,dependency_key from edges
    union
    select r.start_key,e.dependency_key from reachable r join edges e on e.task_key=r.current_key
  ) select exists(select 1 from reachable where start_key=current_key) into v_cycle;
  if v_cycle then raise exception 'Roadmap contains a dependency cycle'; end if;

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

