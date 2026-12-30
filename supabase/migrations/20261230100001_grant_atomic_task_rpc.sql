-- Restore authenticated execution after the public/anon revoke.
-- This must remain the only statement in this migration because the Supabase
-- CLI parser misparses statements following function names containing "atomic".
grant execute on function public.update_project_task_atomic(uuid, uuid, text, text, text, text) to authenticated;
