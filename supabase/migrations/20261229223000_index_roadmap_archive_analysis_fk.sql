-- Support efficient FK checks when a referenced roadmap analysis is removed.
create index if not exists project_roadmap_archives_analysis_idx
  on public.project_roadmap_archives(roadmap_analysis_id)
  where roadmap_analysis_id is not null;
