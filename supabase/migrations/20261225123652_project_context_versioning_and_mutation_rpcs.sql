-- Track the exact project inputs used by each generated artifact.
alter table public.projects
  add column if not exists context_version integer not null default 1
  check (context_version > 0);

alter table public.project_analyses
  add column if not exists context_version integer not null default 1
  check (context_version > 0);

alter table public.project_tasks
  add column if not exists context_version integer not null default 1
  check (context_version > 0);

create or replace function public.guard_project_analysis_context()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_context_version integer;
  v_discovery public.project_analyses%rowtype;
  v_architecture public.project_analyses%rowtype;
begin
  select p.context_version into v_context_version
  from public.projects p where p.id = new.project_id and p.owner_id = new.owner_id;
  if v_context_version is null then raise exception 'Project not found'; end if;

  if tg_op = 'INSERT' then
    new.context_version := v_context_version;
    if new.kind = 'architecture' then
      select * into v_discovery from public.project_analyses a
      where a.project_id = new.project_id and a.owner_id = new.owner_id and a.kind = 'discovery'
      order by a.version desc limit 1;
      if v_discovery.id is null or v_discovery.approved_at is null
        or v_discovery.context_version <> v_context_version then
        raise exception 'Discovery is stale. Regenerate and approve discovery before architecture.';
      end if;
    elsif new.kind = 'roadmap' then
      select * into v_discovery from public.project_analyses a
      where a.project_id = new.project_id and a.owner_id = new.owner_id and a.kind = 'discovery'
      order by a.version desc limit 1;
      select * into v_architecture from public.project_analyses a
      where a.project_id = new.project_id and a.owner_id = new.owner_id and a.kind = 'architecture'
      order by a.version desc limit 1;
      if v_discovery.id is null or v_architecture.id is null
        or v_discovery.approved_at is null or v_architecture.approved_at is null
        or v_discovery.context_version <> v_context_version
        or v_architecture.context_version <> v_context_version then
        raise exception 'Planning inputs are stale. Regenerate and approve discovery and architecture before roadmap.';
      end if;
    end if;
  else
    if old.context_version <> v_context_version then
      raise exception 'This planning artifact is stale because project sources or requirements changed. Regenerate it before editing or approving.';
    end if;
  end if;
  return new;
end;
$$;

create trigger project_analyses_context_guard
before insert or update on public.project_analyses
for each row execute function public.guard_project_analysis_context();

create or replace function public.guard_project_task_context()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_context_version integer;
begin
  select p.context_version into v_context_version
  from public.projects p where p.id = new.project_id and p.owner_id = new.owner_id;
  if v_context_version is null then raise exception 'Project not found'; end if;
  if tg_op = 'INSERT' then
    new.context_version := v_context_version;
  elsif old.context_version <> v_context_version then
    raise exception 'This roadmap is stale because project inputs changed. Regenerate the roadmap before updating tasks.';
  end if;
  return new;
end;
$$;

create trigger project_tasks_context_guard
before insert or update on public.project_tasks
for each row execute function public.guard_project_task_context();


-- Enforce input mutation rules at the table boundary, not only in route handlers.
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
    v_operation := 'project_update';
    if tg_op = 'UPDATE' and (new.project_id <> old.project_id or new.owner_id <> old.owner_id) then
      raise exception 'Requirements cannot be moved between projects or owners';
    end if;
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
      return new; -- Extraction status and cached text are processing metadata, not input mutations.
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

create trigger requirements_input_guard
before insert or update or delete on public.requirements
for each row execute function public.guard_project_input_mutation();

create trigger project_files_input_guard
before insert or update or delete on public.project_files
for each row execute function public.guard_project_input_mutation();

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

create trigger requirements_context_version
 after insert or update or delete on public.requirements
 for each row execute function public.bump_project_context_after_input_mutation();

create trigger project_files_context_version
 after insert or delete on public.project_files
 for each row execute function public.bump_project_context_after_input_mutation();

create or replace function public.guard_project_metadata_context()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.name is distinct from old.name or new.description is distinct from old.description
    or new.source is distinct from old.source or new.github_url is distinct from old.github_url then
    if auth.uid() is null or old.owner_id <> auth.uid() then raise exception 'Authentication required'; end if;
    if not exists (select 1 from public.project_generation_locks l
      where l.project_id = old.id and l.owner_id = old.owner_id
        and l.operation = 'project_update' and l.expires_at > now()) then
      raise exception 'An active project update lock is required';
    end if;
    if exists (select 1 from public.project_tasks t where t.project_id = old.id and t.owner_id = old.owner_id) then
      raise exception 'Project details are locked after roadmap generation';
    end if;
    new.context_version := old.context_version + 1;
  end if;
  if new.context_version < old.context_version then raise exception 'Project context version cannot decrease'; end if;
  return new;
end;
$$;

create trigger projects_context_version
before update on public.projects
for each row execute function public.guard_project_metadata_context();

create or replace function public.record_project_source_file(
  p_project_id uuid,
  p_storage_path text,
  p_file_name text,
  p_mime_type text,
  p_size_bytes bigint
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_project public.projects%rowtype;
  v_file public.project_files%rowtype;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select * into v_project from public.projects p
  where p.id = p_project_id and p.owner_id = v_user and p.archived_at is null
  for update;
  if not found then raise exception 'Project not found or archived'; end if;
  if not exists (select 1 from public.project_generation_locks l
    where l.project_id = p_project_id and l.owner_id = v_user and l.operation = 'upload' and l.expires_at > now()) then
    raise exception 'An active upload lock is required';
  end if;
  if exists (select 1 from public.project_tasks t where t.project_id = p_project_id and t.owner_id = v_user) then
    raise exception 'Project inputs are locked after roadmap generation. Create a new project to change the implementation scope.';
  end if;
  if p_storage_path not like v_user::text || '/' || p_project_id::text || '/%' then
    raise exception 'Invalid source storage path';
  end if;
  if p_size_bytes <= 0 or p_size_bytes > 26214400 then raise exception 'Source file must be between 1 byte and 25 MB'; end if;
  if nullif(trim(p_file_name), '') is null or char_length(p_file_name) > 255 then raise exception 'Invalid source file name'; end if;
  if p_mime_type not in ('application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/plain','text/markdown','application/json','application/yaml','text/typescript','application/javascript','image/png','image/jpeg','image/webp') then raise exception 'Unsupported source MIME type'; end if;

  insert into public.project_files(project_id, owner_id, storage_path, file_name, mime_type, size_bytes)
  values (p_project_id, v_user, p_storage_path, p_file_name, p_mime_type, p_size_bytes)
  returning * into v_file;

  select * into v_project from public.projects p where p.id = p_project_id and p.owner_id = v_user;
  return jsonb_build_object('file', to_jsonb(v_file), 'context_version', v_project.context_version);
end;
$$;

create or replace function public.remove_project_source_file(p_project_id uuid, p_file_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_project public.projects%rowtype;
  v_file public.project_files%rowtype;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select * into v_project from public.projects p
  where p.id = p_project_id and p.owner_id = v_user and p.archived_at is null
  for update;
  if not found then raise exception 'Project not found or archived'; end if;
  if not exists (select 1 from public.project_generation_locks l
    where l.project_id = p_project_id and l.owner_id = v_user and l.operation = 'upload' and l.expires_at > now()) then
    raise exception 'An active upload lock is required';
  end if;
  if exists (select 1 from public.project_tasks t where t.project_id = p_project_id and t.owner_id = v_user) then
    raise exception 'Project inputs are locked after roadmap generation. Create a new project to change the implementation scope.';
  end if;
  select * into v_file from public.project_files f
  where f.id = p_file_id and f.project_id = p_project_id and f.owner_id = v_user
  for update;
  if not found then raise exception 'Source file not found'; end if;
  delete from public.project_files where id = p_file_id and project_id = p_project_id and owner_id = v_user;
  select * into v_project from public.projects p where p.id = p_project_id and p.owner_id = v_user;
  return jsonb_build_object('storage_path', v_file.storage_path, 'context_version', v_project.context_version);
end;
$$;

create or replace function public.mutate_project_requirement(
  p_project_id uuid,
  p_requirement_id uuid,
  p_action text,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_project public.projects%rowtype;
  v_requirement public.requirements%rowtype;
  v_context_version integer;
  v_event text;
  v_summary text;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if p_action not in ('create', 'update', 'delete') then raise exception 'Invalid requirement action'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'Invalid requirement payload'; end if;
  select * into v_project from public.projects p
  where p.id = p_project_id and p.owner_id = v_user and p.archived_at is null
  for update;
  if not found then raise exception 'Project not found or archived'; end if;
  if not exists (select 1 from public.project_generation_locks l
    where l.project_id = p_project_id and l.owner_id = v_user and l.operation = 'project_update' and l.expires_at > now()) then
    raise exception 'An active project update lock is required';
  end if;
  if exists (select 1 from public.project_tasks t where t.project_id = p_project_id and t.owner_id = v_user) then
    raise exception 'Requirements are locked after roadmap generation. Create a new project to change the implementation scope.';
  end if;

  if p_action in ('create', 'update') then
    if p_action = 'create' then
      if nullif(trim(p_payload->>'title'), '') is null or char_length(trim(p_payload->>'title')) > 180 then
        raise exception 'Requirement title must be between 1 and 180 characters';
      end if;
      if coalesce(p_payload->>'category', 'Functional') not in ('Functional','Non-functional','Constraint','Assumption','Open question') then raise exception 'Invalid requirement category'; end if;
      if coalesce(p_payload->>'priority', 'Must') not in ('Must','Should','Could') then raise exception 'Invalid requirement priority'; end if;
      if coalesce(p_payload->>'status', 'Draft') not in ('Draft','Needs review','Approved') then raise exception 'Invalid requirement status'; end if;
      insert into public.requirements(project_id, owner_id, title, description, category, priority, status, acceptance_criteria)
      values (p_project_id, v_user, trim(p_payload->>'title'), coalesce(p_payload->>'description',''),
        coalesce(p_payload->>'category','Functional'), coalesce(p_payload->>'priority','Must'),
        coalesce(p_payload->>'status','Draft'), coalesce(p_payload->>'acceptance_criteria',''))
      returning * into v_requirement;
      v_event := 'requirement_added'; v_summary := 'Requirement added';
    else
      select * into v_requirement from public.requirements r
      where r.id = p_requirement_id and r.project_id = p_project_id and r.owner_id = v_user for update;
      if not found then raise exception 'Requirement not found'; end if;
      if p_payload ? 'title' and (nullif(trim(p_payload->>'title'), '') is null or char_length(trim(p_payload->>'title')) > 180) then
        raise exception 'Requirement title must be between 1 and 180 characters';
      end if;
      if p_payload ? 'category' and coalesce(p_payload->>'category','') not in ('Functional','Non-functional','Constraint','Assumption','Open question') then raise exception 'Invalid requirement category'; end if;
      if p_payload ? 'priority' and coalesce(p_payload->>'priority','') not in ('Must','Should','Could') then raise exception 'Invalid requirement priority'; end if;
      if p_payload ? 'status' and coalesce(p_payload->>'status','') not in ('Draft','Needs review','Approved') then raise exception 'Invalid requirement status'; end if;
      update public.requirements set
        title = case when p_payload ? 'title' then trim(p_payload->>'title') else v_requirement.title end,
        description = case when p_payload ? 'description' then p_payload->>'description' else v_requirement.description end,
        category = case when p_payload ? 'category' then p_payload->>'category' else v_requirement.category end,
        priority = case when p_payload ? 'priority' then p_payload->>'priority' else v_requirement.priority end,
        status = case when p_payload ? 'status' then p_payload->>'status' else v_requirement.status end,
        acceptance_criteria = case when p_payload ? 'acceptance_criteria' then p_payload->>'acceptance_criteria' else v_requirement.acceptance_criteria end
      where id = p_requirement_id and project_id = p_project_id and owner_id = v_user
      returning * into v_requirement;
      v_event := 'requirement_updated'; v_summary := 'Requirement updated';
    end if;
  else
    delete from public.requirements where id = p_requirement_id and project_id = p_project_id and owner_id = v_user
    returning * into v_requirement;
    if not found then raise exception 'Requirement not found'; end if;
    v_event := 'requirement_removed'; v_summary := 'Requirement removed';
  end if;

  select p.context_version into v_context_version from public.projects p
  where p.id = p_project_id and p.owner_id = v_user;
  return jsonb_build_object('requirement', case when p_action = 'delete' then null else to_jsonb(v_requirement) end,
    'context_version', v_context_version, 'deleted', p_action = 'delete');
end;
$$;

revoke all on function public.record_project_source_file(uuid, text, text, text, bigint) from public, anon;
revoke all on function public.remove_project_source_file(uuid, uuid) from public, anon;
revoke all on function public.mutate_project_requirement(uuid, uuid, text, jsonb) from public, anon;
grant execute on function public.record_project_source_file(uuid, text, text, text, bigint) to authenticated;
grant execute on function public.remove_project_source_file(uuid, uuid) to authenticated;
grant execute on function public.mutate_project_requirement(uuid, uuid, text, jsonb) to authenticated;


update storage.buckets set allowed_mime_types = array[
  'application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain', 'text/markdown', 'application/json', 'application/yaml',
  'text/typescript', 'application/javascript', 'image/png', 'image/jpeg', 'image/webp'
] where id = 'project-assets';
