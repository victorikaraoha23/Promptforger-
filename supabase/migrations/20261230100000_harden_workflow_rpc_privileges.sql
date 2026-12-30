-- Reapply workflow RPC privileges after creation.
-- Keep these grants separate from update_project_task_atomic: Supabase CLI versions
-- with the ATOMIC identifier splitter bug misparse statements after that function.
revoke all on public.project_generation_locks from anon, authenticated;
revoke all on public.generation_usage_reservations from anon, authenticated;
revoke all on function public.acquire_project_generation_lock(uuid) from public;
revoke all on function public.release_project_generation_lock(uuid) from public;
revoke all on function public.reserve_generation_usage() from public;
revoke all on function public.update_project_task_atomic(uuid, uuid, text, text, text, text) from public;
revoke all on function public.sync_project_progress_from_tasks() from public, anon;
grant execute on function public.acquire_project_generation_lock(uuid) to authenticated;
grant execute on function public.release_project_generation_lock(uuid) to authenticated;
grant execute on function public.reserve_generation_usage() to authenticated;
grant execute on function public.update_project_task_atomic(uuid, uuid, text, text, text, text) to authenticated;
