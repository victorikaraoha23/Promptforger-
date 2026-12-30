-- Reapply workflow RPC privileges after creation.
-- Keep this migration free of CREATE FUNCTION statements whose names include
-- "atomic": affected Supabase CLI versions misparse following statements.
revoke all on table public.project_generation_locks from PUBLIC, anon, authenticated;
revoke all on table public.generation_usage_reservations from PUBLIC, anon, authenticated;
grant select on table public.project_generation_locks to authenticated;
grant select on table public.generation_usage_reservations to authenticated;

revoke all on function public.acquire_project_generation_lock(uuid, text) from PUBLIC, anon;
revoke all on function public.release_project_generation_lock(uuid) from PUBLIC, anon;
revoke all on function public.reserve_generation_usage() from PUBLIC, anon;
revoke all on function public.update_project_task_atomic(uuid, uuid, text, text, text, text) from PUBLIC, anon;
revoke all on function public.sync_project_progress_from_tasks() from PUBLIC, anon;

grant execute on function public.acquire_project_generation_lock(uuid, text) to authenticated;
grant execute on function public.release_project_generation_lock(uuid) to authenticated;
grant execute on function public.reserve_generation_usage() to authenticated;
grant execute on function public.update_project_task_atomic(uuid, uuid, text, text, text, text) to authenticated;
