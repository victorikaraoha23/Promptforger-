-- Cover owner foreign keys and the common owner/project lookup pattern.
create index if not exists project_consultation_turns_owner_project_idx
  on public.project_consultation_turns(owner_id, project_id, turn_number desc);
create index if not exists project_blueprints_owner_project_idx
  on public.project_blueprints(owner_id, project_id, version desc);
