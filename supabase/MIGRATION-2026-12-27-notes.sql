-- Healthy migration — Dec 27, 2026
-- Run once in the Supabase dashboard SQL editor
-- (project uwwofnhuiinftmcvbuko, ian@applifyhq.com org).
-- Adds per-exercise notes to active/finished sessions.
-- Until this runs, the app saves notes on-device only (localStorage)
-- and merges them back in; after it runs, the next note save syncs
-- to the database and partner mode shares notes live.
alter table public.session_exercises add column if not exists note text;
alter table public.session_exercises add column if not exists note_updated_at timestamptz;
