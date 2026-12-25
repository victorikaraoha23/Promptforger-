-- Remove the legacy one-argument overload. Its coexistence with the defaulted
-- two-argument function makes PostgREST unable to resolve one-argument calls.
drop function if exists public.acquire_project_generation_lock(uuid);

-- SECURITY INVOKER functions need the caller's table privileges; RLS remains
-- the ownership boundary for lock rows and reservations.
grant select, insert, update, delete on public.project_generation_locks to authenticated;
grant select, insert on public.generation_usage_reservations to authenticated;

revoke all on function public.acquire_project_generation_lock(uuid, text) from public, anon;
grant execute on function public.acquire_project_generation_lock(uuid, text) to authenticated;
