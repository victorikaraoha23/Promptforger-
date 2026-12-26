-- A superseded task is immutable historical work and cannot be edited or reopened.
create or replace function public.prevent_mutating_superseded_task()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if old.status = 'superseded' then
    raise exception 'Superseded tasks are immutable historical records';
  end if;
  return new;
end;
$$;
create trigger project_tasks_prevent_mutating_superseded
before update on public.project_tasks
for each row execute function public.prevent_mutating_superseded_task();
revoke all on function public.prevent_mutating_superseded_task() from public, anon;
