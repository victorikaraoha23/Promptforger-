alter table public.projects add column if not exists progress smallint not null default 0 check (progress between 0 and 100);
alter table public.projects add column if not exists phase text not null default 'Project discovery';
