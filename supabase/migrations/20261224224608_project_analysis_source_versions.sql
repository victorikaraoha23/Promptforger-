alter table public.project_analyses
  add column if not exists source_version integer
  check (source_version is null or source_version > 0);

comment on column public.project_analyses.source_version is
  'Version of the upstream planning artifact used to generate this record: discovery for architecture, architecture for roadmap.';
