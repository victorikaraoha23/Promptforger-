-- Conversational engineering consultation and immutable approved blueprint history.
create table public.project_consultation_turns (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  turn_number integer not null check (turn_number between 1 and 40),
  context_version integer not null check (context_version > 0),
  user_message text not null check (char_length(trim(user_message)) between 2 and 6000),
  assistant_message text not null check (char_length(trim(assistant_message)) between 10 and 5000),
  proposal jsonb not null,
  status text not null check (status in ('needs_input', 'ready_for_review')),
  model text,
  created_at timestamptz not null default now(),
  unique (project_id, turn_number)
);
create index project_consultation_turns_project_idx
  on public.project_consultation_turns(project_id, turn_number desc);

create table public.project_blueprints (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  version integer not null check (version > 0),
  context_version integer not null check (context_version > 0),
  consultation_turn_id uuid not null references public.project_consultation_turns(id) on delete restrict,
  content jsonb not null,
  approved_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (project_id, version),
  unique (consultation_turn_id)
);
create index project_blueprints_project_idx
  on public.project_blueprints(project_id, version desc);

alter table public.project_consultation_turns enable row level security;
alter table public.project_blueprints enable row level security;

-- New public-schema tables are not automatically exposed by current Supabase defaults.
revoke all on public.project_consultation_turns, public.project_blueprints from anon, public;
grant select, insert on public.project_consultation_turns, public.project_blueprints to authenticated;
revoke update, delete on public.project_consultation_turns, public.project_blueprints from authenticated;

create policy "Owners can read their consultation turns"
on public.project_consultation_turns for select to authenticated
using ((select auth.uid()) = owner_id and exists (
  select 1 from public.projects p where p.id = project_consultation_turns.project_id and p.owner_id = (select auth.uid())
));

create policy "Owners can create consultation turns"
on public.project_consultation_turns for insert to authenticated
with check ((select auth.uid()) = owner_id and exists (
  select 1 from public.projects p where p.id = project_consultation_turns.project_id and p.owner_id = (select auth.uid()) and p.archived_at is null
));

create policy "Owners can read their approved blueprints"
on public.project_blueprints for select to authenticated
using ((select auth.uid()) = owner_id and exists (
  select 1 from public.projects p where p.id = project_blueprints.project_id and p.owner_id = (select auth.uid())
));

create policy "Owners can approve a current consultation proposal"
on public.project_blueprints for insert to authenticated
with check (
  (select auth.uid()) = owner_id
  and exists (
    select 1 from public.projects p
    where p.id = project_blueprints.project_id and p.owner_id = project_blueprints.owner_id
      and p.archived_at is null and p.context_version = project_blueprints.context_version
  )
  and exists (
    select 1 from public.project_consultation_turns t
    where t.id = project_blueprints.consultation_turn_id and t.project_id = project_blueprints.project_id
      and t.owner_id = project_blueprints.owner_id and t.context_version = project_blueprints.context_version
      and t.status = 'ready_for_review' and t.proposal = project_blueprints.content
      and t.turn_number = (
        select max(latest.turn_number) from public.project_consultation_turns latest
        where latest.project_id = project_blueprints.project_id and latest.owner_id = project_blueprints.owner_id
      )
  )
);

-- Approved blueprints are immutable. A new direction always creates a new version.

