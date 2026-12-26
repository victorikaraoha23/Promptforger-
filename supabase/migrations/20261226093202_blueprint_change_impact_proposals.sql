-- Store proposed changes separately from approved blueprints and implementation history.
create table public.project_blueprint_change_proposals (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  source_blueprint_id uuid not null references public.project_blueprints(id) on delete restrict,
  source_blueprint_version integer not null check (source_blueprint_version > 0),
  request text not null check (char_length(trim(request)) between 2 and 6000),
  impact_plan jsonb not null,
  project_snapshot jsonb not null default '{}'::jsonb,
  status text not null default 'proposed' check (status in ('proposed', 'approved', 'rejected', 'superseded')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index project_blueprint_change_proposals_owner_project_idx
  on public.project_blueprint_change_proposals(owner_id, project_id, created_at desc);
alter table public.project_blueprint_change_proposals enable row level security;
revoke all on public.project_blueprint_change_proposals from anon, public;
grant select, insert, update on public.project_blueprint_change_proposals to authenticated;
create policy "Owners can read change proposals"
on public.project_blueprint_change_proposals for select to authenticated
using ((select auth.uid()) = owner_id and exists (
  select 1 from public.projects p where p.id = project_blueprint_change_proposals.project_id and p.owner_id = (select auth.uid())
));
create policy "Owners can create change proposals"
on public.project_blueprint_change_proposals for insert to authenticated
with check ((select auth.uid()) = owner_id and exists (
  select 1 from public.projects p where p.id = project_blueprint_change_proposals.project_id and p.owner_id = (select auth.uid()) and p.archived_at is null
));
create policy "Owners can review their change proposals"
on public.project_blueprint_change_proposals for update to authenticated
using ((select auth.uid()) = owner_id and status = 'proposed')
with check ((select auth.uid()) = owner_id and status in ('approved', 'rejected', 'superseded'));
