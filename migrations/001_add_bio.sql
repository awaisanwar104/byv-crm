-- Migration 001 — adds bio column for LinkedIn/Instagram contact scraping
alter table public.leads add column if not exists bio text;
