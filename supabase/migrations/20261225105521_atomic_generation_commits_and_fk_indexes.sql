-- Commit an AI planning artifact and all dependent rows in one Postgres transaction.
-- The caller must hold the per-project workflow lock and satisfy RLS as the owner.
create or replace function public.commit_project_generation(
  p_project_id uuid,
  p_kind text,
  p_content jsonb,
  p_answers jsonb default '{}'::jsonb,
  p_source_version integer default null,
  p_model text default null,
  p_input_tokens integer default null,
  p_output_tokens integer default null,
  p_tasks jsonb default '[]'::jsonb,
  p_phase text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_project public.projects%rowtype;
  v_discovery public.project_analyses%rowtype;
  v_architecture public.project_analyses%rowtype;
  v_analysis public.project_analyses%rowtype;
  v_task jsonb;
  v_dependency text;
  v_task_id uuid;
  v_task_ids jsonb := '{}'::jsonb;
  v_returned_task_ids jsonb := '[]'::jsonb;
  v_version integer;
  v_count integer;
  v_distinct_count integer;
  v_cycle boolean := false;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if p_kind not in ('discovery', 'architecture', 'roadmap') then
    raise exception 'Invalid planning stage';
  end if;
  if p_content is null or jsonb_typeof(p_content) <> 'object' then
    raise exception 'Planning content must be a JSON object';
  end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    raise exception 'Planning answers must be a JSON object';
  end if;
  if p_tasks is null or jsonb_typeof(p_tasks) <> 'array' then
    raise exception 'Task payload must be a JSON array';
  end if;
  if (p_kind = 'roadmap' and jsonb_array_length(p_tasks) not between 4 and 40)
    or (p_kind <> 'roadmap' and jsonb_array_length(p_tasks) <> 0) then
    raise exception 'Invalid task count for planning stage';
  end if;

  select * into v_project from public.projects
  where id = p_project_id and owner_id = v_user and archived_at is null
  for update;
  if not found then raise exception 'Project not found or archived'; end if;

  if not exists (
    select 1 from public.project_generation_locks l
    where l.project_id = p_project_id and l.owner_id = v_user
      and l.operation = 'workflow' and l.expires_at > now()
  ) then
    raise exception 'An active workflow lock is required';
  end if;

  if exists (select 1 from public.project_tasks t where t.project_id = p_project_id and t.owner_id = v_user)
    and p_kind <> 'roadmap' then
    raise exception 'Planning artifacts are locked after roadmap generation';
  end if;

  select * into v_discovery from public.project_analyses
  where project_id = p_project_id and owner_id = v_user and kind = 'discovery'
  order by version desc limit 1;
  select * into v_architecture from public.project_analyses
  where project_id = p_project_id and owner_id = v_user and kind = 'architecture'
  order by version desc limit 1;

  if p_kind = 'architecture' and (v_discovery.id is null or v_discovery.approved_at is null) then
    raise exception 'Approve discovery before generating architecture';
  end if;
  if p_kind = 'architecture' and p_source_version is distinct from v_discovery.version then
    raise exception 'Architecture source version is stale';
  end if;
  if p_kind = 'roadmap' and (
    v_discovery.id is null or v_discovery.approved_at is null
    or v_architecture.id is null or v_architecture.approved_at is null
    or v_architecture.source_version is distinct from v_discovery.version
    or p_source_version is distinct from v_architecture.version
  ) then
    raise exception 'Approve the latest discovery and architecture before generating the roadmap';
  end if;
  if p_kind = 'roadmap' and exists (
    select 1 from public.project_tasks t where t.project_id = p_project_id and t.owner_id = v_user
  ) then
    raise exception 'A roadmap already exists for this project';
  end if;

  select coalesce(max(a.version), 0) + 1 into v_version
  from public.project_analyses a
  where a.project_id = p_project_id and a.owner_id = v_user and a.kind = p_kind;

  if p_kind = 'roadmap' then
    select count(*), count(distinct task->>'key') into v_count, v_distinct_count
    from jsonb_array_elements(p_tasks) as item(task);
    if v_count <> v_distinct_count or exists (
      select 1 from jsonb_array_elements(p_tasks) as item(task)
      where nullif(task->>'key', '') is null or nullif(task->>'phase', '') is null
        or nullif(task->>'title', '') is null or nullif(task->>'description', '') is null
        or jsonb_typeof(coalesce(task->'dependsOn', '[]'::jsonb)) <> 'array'
    ) then
      raise exception 'Roadmap contains duplicate or incomplete tasks';
    end if;
    if exists (
      select 1 from jsonb_array_elements(p_tasks) as item(task)
      cross join lateral jsonb_array_elements_text(coalesce(task->'dependsOn', '[]'::jsonb)) dep(key)
      where dep.key = task->>'key'
        or not exists (select 1 from jsonb_array_elements(p_tasks) candidate(task2) where task2->>'key' = dep.key)
    ) then
      raise exception 'Roadmap contains an invalid task dependency';
    end if;
    if exists (
      select 1 from jsonb_array_elements(p_tasks) item(task)
      cross join lateral jsonb_array_elements_text(coalesce(task->'dependsOn', '[]'::jsonb)) dep(key)
      group by task->>'key', dep.key having count(*) > 1
    ) then
      raise exception 'Roadmap contains duplicate task dependencies';
    end if;

    with recursive edges(task_key, dependency_key) as (
      select task->>'key', dep.key
      from jsonb_array_elements(p_tasks) item(task)
      cross join lateral jsonb_array_elements_text(coalesce(task->'dependsOn', '[]'::jsonb)) dep(key)
    ), walk(start_key, current_key, path, cycle) as (
      select task_key, dependency_key, array[task_key, dependency_key], task_key = dependency_key
      from edges
      union all
      select w.start_key, e.dependency_key, w.path || e.dependency_key, e.dependency_key = any(w.path)
      from walk w join edges e on e.task_key = w.current_key where not w.cycle
    )
    select exists(select 1 from walk where cycle) into v_cycle;
    if v_cycle then raise exception 'Roadmap contains a dependency cycle'; end if;
  end if;

  insert into public.project_analyses(
    project_id, owner_id, kind, version, content, answers, source_version,
    model, input_tokens, output_tokens
  ) values (
    p_project_id, v_user, p_kind, v_version, p_content, p_answers, p_source_version,
    p_model, p_input_tokens, p_output_tokens
  ) returning * into v_analysis;

  if p_kind = 'roadmap' then
    for v_task in select value from jsonb_array_elements(p_tasks)
    loop
      insert into public.project_tasks(
        project_id, owner_id, task_key, phase, title, description, priority,
        acceptance_criteria, verification, prompt, position, status
      ) values (
        p_project_id, v_user, v_task->>'key', v_task->>'phase', v_task->>'title',
        v_task->>'description', v_task->>'priority',
        array(select jsonb_array_elements_text(coalesce(v_task->'acceptanceCriteria', '[]'::jsonb))),
        coalesce(v_task->>'verification', ''), coalesce(v_task->>'prompt', ''),
        (select count(*)::integer from public.project_tasks t where t.project_id = p_project_id and t.owner_id = v_user),
        case when jsonb_array_length(coalesce(v_task->'dependsOn', '[]'::jsonb)) > 0 then 'todo' else 'ready' end
      ) returning id into v_task_id;
      v_task_ids := v_task_ids || jsonb_build_object(v_task->>'key', v_task_id);
      v_returned_task_ids := v_returned_task_ids || jsonb_build_array(v_task_id);
    end loop;

    for v_task in select value from jsonb_array_elements(p_tasks)
    loop
      for v_dependency in select value from jsonb_array_elements_text(coalesce(v_task->'dependsOn', '[]'::jsonb))
      loop
        insert into public.project_task_dependencies(task_id, depends_on_task_id, owner_id)
        values (
          (v_task_ids->>(v_task->>'key'))::uuid,
          (v_task_ids->>v_dependency)::uuid,
          v_user
        );
      end loop;
    end loop;
  end if;

  insert into public.project_activity(project_id, owner_id, event_type, summary, details)
  values (
    p_project_id, v_user, p_kind || '_generated',
    case p_kind when 'discovery' then 'Discovery brief generated'
      when 'architecture' then 'Architecture proposal generated'
      else 'Implementation roadmap generated' end,
    jsonb_build_object('analysis_id', v_analysis.id, 'version', v_analysis.version, 'model', p_model)
  );

  update public.projects set
    phase = coalesce(p_phase, case p_kind when 'discovery' then 'Product discovery'
      when 'architecture' then 'Architecture review' else 'Implementation planning' end),
    status = case when p_kind = 'discovery' then 'discovery' else 'planning' end
  where id = p_project_id and owner_id = v_user;

  return jsonb_build_object('analysis', to_jsonb(v_analysis), 'taskIds', v_returned_task_ids);
end;
$$;

revoke all on function public.commit_project_generation(uuid, text, jsonb, jsonb, integer, text, integer, integer, jsonb, text) from public, anon;
grant execute on function public.commit_project_generation(uuid, text, jsonb, jsonb, integer, text, integer, integer, jsonb, text) to authenticated;

-- Cover the referencing side of foreign keys used by RLS checks and cascading deletes.
create index if not exists project_activity_owner_idx on public.project_activity(owner_id);
create index if not exists project_analyses_owner_idx on public.project_analyses(owner_id);
create index if not exists project_files_owner_idx on public.project_files(owner_id);
create index if not exists project_task_dependencies_depends_on_idx on public.project_task_dependencies(depends_on_task_id);
create index if not exists project_tasks_owner_idx on public.project_tasks(owner_id);
create index if not exists requirements_owner_idx on public.requirements(owner_id);
