create index if not exists project_generation_locks_owner_idx
  on public.project_generation_locks(owner_id);
