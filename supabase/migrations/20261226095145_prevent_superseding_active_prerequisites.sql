-- Never retire a prerequisite while an active task still depends on it.
create or replace function public.prevent_superseding_active_prerequisites()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.status = 'superseded' and old.status <> 'superseded' and exists (
    select 1 from public.project_task_dependencies d
    join public.project_tasks downstream on downstream.id = d.task_id
    where d.depends_on_task_id = old.id and downstream.status <> 'superseded'
  ) then
    raise exception 'This task is a prerequisite for active work. Reassess dependent tasks before superseding it';
  end if;
  return new;
end;
$$;
create trigger project_tasks_prevent_orphaned_dependents
before update of status on public.project_tasks
for each row execute function public.prevent_superseding_active_prerequisites();
