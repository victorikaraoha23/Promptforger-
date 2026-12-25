-- The archive is immutable from the Data API: authenticated owners may read
-- and create snapshots, but cannot alter or delete history. Anonymous access is off.
revoke all on table public.project_roadmap_archives from anon, authenticated;
grant select, insert on table public.project_roadmap_archives to authenticated;
