-- Keep derived analysis lineage consistent when a blueprint change creates new versions.
create or replace function public.set_blueprint_analysis_source_version()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_source_version integer;
  v_source_kind text;
begin
  if new.source_blueprint_id is null then return new; end if;
  if new.kind = 'architecture' then v_source_kind := 'discovery';
  elsif new.kind = 'roadmap' then v_source_kind := 'architecture';
  else return new;
  end if;
  select a.version into v_source_version
  from public.project_analyses a
  where a.project_id = new.project_id and a.owner_id = new.owner_id
    and a.kind = v_source_kind and a.source_blueprint_id = new.source_blueprint_id
  order by a.version desc limit 1;
  if v_source_version is null then
    raise exception 'The source blueprint analysis version is missing';
  end if;
  new.source_version := v_source_version;
  return new;
end;
$$;
create trigger project_analyses_set_blueprint_source_version
before insert on public.project_analyses
for each row execute function public.set_blueprint_analysis_source_version();
