-- SECURITY INVOKER workflow RPCs rely on authenticated table privileges plus RLS.
grant select, insert, update, delete on public.project_generation_locks to authenticated;
grant select, insert on public.generation_usage_reservations to authenticated;
