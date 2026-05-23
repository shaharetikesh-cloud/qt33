-- Deploy manually after approval. Safe to re-run.
alter table public.substations
add column if not exists is_active boolean not null default true;
