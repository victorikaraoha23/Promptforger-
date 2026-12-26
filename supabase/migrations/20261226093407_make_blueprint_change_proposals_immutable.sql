-- Keep impact assessments immutable; future approval uses a validated transactional RPC.
revoke update on public.project_blueprint_change_proposals from authenticated;
drop policy if exists "Owners can review their change proposals" on public.project_blueprint_change_proposals;
