-- Prevent direct clients from editing the revision counter or cached source text
-- without going through the same lock/version rules as the application routes.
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
  elsif new.context_version is distinct from old.context_version then
    if current_setting('promptforger.context_mutation', true) is distinct from 'on'
      or new.context_version <> old.context_version + 1 then
      raise exception 'Project context version is managed by project input mutations';
    end if;
  end if;
  return new;
end;
$$;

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
      if new.extracted_text is distinct from old.extracted_text then
        if auth.uid() is null or v_owner_id <> auth.uid() then raise exception 'Authentication required'; end if;
        if not exists (select 1 from public.projects p where p.id = v_project_id and p.owner_id = v_owner_id and p.archived_at is null) then
          raise exception 'Project not found or archived';
        end if;
        if not exists (select 1 from public.project_generation_locks l
          where l.project_id = v_project_id and l.owner_id = v_owner_id
            and l.operation = 'workflow' and l.expires_at > now()) then
          raise exception 'An active workflow lock is required to refresh extracted source content';
        end if;
        if exists (select 1 from public.project_tasks t where t.project_id = v_project_id and t.owner_id = v_owner_id) then
          raise exception 'Source content is locked after roadmap generation';
        end if;
      end if;
      return new; -- Processing status alone does not change the source context.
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
    v_event := case when tg_op = 'INSERT' then 'source_file_added' when tg_op = 'UPDATE' then 'source_content_refreshed' else 'source_file_removed' end;
    v_summary := case when tg_op = 'INSERT' then 'Source file added' when tg_op = 'UPDATE' then 'Source content refreshed' else 'Source file removed' end;
    v_details := jsonb_build_object('file_id', case when tg_op = 'DELETE' then old.id else new.id end,
      'file_name', case when tg_op = 'DELETE' then old.file_name else new.file_name end);
  end if;
  perform set_config('promptforger.context_mutation', 'on', true);
  update public.projects set context_version = context_version + 1
  where id = v_project_id and owner_id = v_owner_id returning context_version into v_version;
  insert into public.project_activity(project_id, owner_id, event_type, summary, details)
  values (v_project_id, v_owner_id, v_event, v_summary, v_details || jsonb_build_object('context_version', v_version));
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists project_files_context_version on public.project_files;
create trigger project_files_context_version
 after insert or delete or update of extracted_text on public.project_files
 for each row execute function public.bump_project_context_after_input_mutation();
