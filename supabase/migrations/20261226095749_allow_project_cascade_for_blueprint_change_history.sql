-- Change history is project-owned data. Deleting a project must remove the full history graph.
alter table public.project_blueprints
  drop constraint if exists project_blueprints_consultation_turn_id_fkey,
  add constraint project_blueprints_consultation_turn_id_fkey
    foreign key (consultation_turn_id) references public.project_consultation_turns(id) on delete cascade;

alter table public.project_blueprint_change_proposals
  drop constraint if exists project_blueprint_change_proposals_source_blueprint_id_fkey,
  add constraint project_blueprint_change_proposals_source_blueprint_id_fkey
    foreign key (source_blueprint_id) references public.project_blueprints(id) on delete cascade;

alter table public.project_blueprint_change_commits
  drop constraint if exists project_blueprint_change_commits_proposal_id_fkey,
  drop constraint if exists project_blueprint_change_commits_source_blueprint_id_fkey,
  drop constraint if exists project_blueprint_change_commits_approved_blueprint_id_fkey,
  drop constraint if exists project_blueprint_change_commits_consultation_turn_id_fkey,
  add constraint project_blueprint_change_commits_proposal_id_fkey
    foreign key (proposal_id) references public.project_blueprint_change_proposals(id) on delete cascade,
  add constraint project_blueprint_change_commits_source_blueprint_id_fkey
    foreign key (source_blueprint_id) references public.project_blueprints(id) on delete cascade,
  add constraint project_blueprint_change_commits_approved_blueprint_id_fkey
    foreign key (approved_blueprint_id) references public.project_blueprints(id) on delete cascade,
  add constraint project_blueprint_change_commits_consultation_turn_id_fkey
    foreign key (consultation_turn_id) references public.project_consultation_turns(id) on delete cascade;
