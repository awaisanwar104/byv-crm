-- Migration 002 — Facebook Groups fields
alter table public.leads add column if not exists post_url text;
alter table public.leads add column if not exists comments_count integer default 0;
