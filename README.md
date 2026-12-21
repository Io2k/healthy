# Healthy — family workout tracker

Web version of Ian's Workout Tracker Space, at **healthy.applifyhq.com**
(a pun on Hevy). Family-only: every screen is gated behind Supabase Auth
accounts, so Ian and his son sign in on separate phones and can run partner
workouts together live.

## Stack (Harvest Tracker pattern)

- Plain HTML/CSS/JS, no build step: `index.html`, `style.css`, `app.js`
- Supabase via CDN (`@supabase/supabase-js@2`): Auth (email/password),
  Postgres with Row Level Security, Realtime for partner sync
- Cloudflare Pages, auto-deploy from GitHub `main`
- Supabase project ref `uwwofnhuiinftmcvbuko` (ian@applifyhq.com account);
  URL + anon (public client) key are at the top of `app.js`
- Account-confirmation email via Resend SMTP (configured in Supabase
  dashboard → Authentication → SMTP; app messaging is confirm-email friendly)

## Setup / deploy notes

1. Run `supabase/schema.sql` once in the Supabase SQL editor. It creates
   tables, RLS policies, the `join_session` RPC, Realtime publication
   entries, a profile trigger, and seeds the 114-exercise library.
   Safe to re-run (idempotent guards; seed uses `on conflict do nothing`).
2. Push this folder to GitHub and connect Cloudflare Pages
   (framework: none, output dir: root). Point `healthy.applifyhq.com` at it.
3. Ian creates his account with ianoliver2k@gmail.com, confirms email,
   then Stats → Import Hevy history with `workout_data.csv`. Everything
   imports under the signed-in user. His son creates his own account.

## Tables

| Table | Purpose |
|---|---|
| `profiles` | display name per auth user (auto-created by trigger) |
| `exercises` | shared seed library (`owner_id` null, read-only) + per-user custom exercises |
| `routines` / `routine_exercises` | user-built routines (built-ins live in app code) |
| `sessions` | a workout: owner, optional partner, share code, status, shared rest timer (`rest_ends_at`), Hevy `import_key` for dedupe |
| `session_exercises` | exercises in a session, ordered, optional superset group |
| `set_logs` | per-user sets: type (warmup/normal/drop/failure), lb, reps, done; unique per exercise+user+index |

RLS summary: users have full access to their own rows; the seed library is
readable by any signed-in user; session rows are readable/writable only by
the session's owner and partner (`is_session_member`); set logs can only be
written by their owner. Joining by code goes through the `join_session`
security-definer RPC, which only sets `partner_id` to the caller on an
active session with a matching code.

## Partner sync

Host starts any workout → **Partner code** generates e.g. `HLT-4821` →
partner signs in on their phone, Home → Partner workout → enters code.
Both see the same exercise list; each logs their own sets; the partner's
sets and progress bars update live via Supabase Realtime subscriptions on
`set_logs`/`sessions`/`session_exercises`, with a 6-second polling fallback
(skipped while typing). The rest timer is shared state on the session row
(`rest_ends_at`), so either phone can start/adjust/skip it.

## Features

- 5 built-ins (Push, Pull, Legs, Upper Body, Full Body), ~45 min
- 114-exercise library, searchable, muscle-group filter, Ian's Hevy names
- Exercise pictures: ExerciseDB animated GIFs (oss.exercisedb.dev, 180p),
  mapping cached in the seed data (96/114 matched and GIF-verified live; 18 fallback icon — catalog has no correct match, e.g. plain barbell squat, pec deck, face pull); strict press-vs-fly / angle / equipment
  validation (incline dumbbell press shows a press, not a fly). Unmatched
  exercises get an original SVG fallback icon. Custom exercises look up
  ExerciseDB at add time with the same validation and cache the GIF in DB.
  **Non-commercial terms** — AscendAPI attribution in the footer. If this
  ever goes public/monetized, pictures need a paid plan or replacement.
- Custom routines from the library (reorder, supersets, edit, delete)
- Session logging: lb/reps, check-off, add/remove sets, set types,
  supersets, previous performance inline, PR badge, auto rest timer
  (90s default, −15/+30/skip)
- Generate a workout: focus + 30/45/60, movement-pattern slots, weighted
  random avoiding last session's exercises, preview, start or save
- Stats: calendar, weekly volume, muscle-group breakdown (30 days),
  PR list, collapsible history
- Hevy CSV import: parses the standard export, dedupes on
  title+start_time per user, imports history/records only (no routines),
  attributes everything to the signed-in user. Parser verified offline
  against Ian's file: 176 sessions / 2,722 sets.

## Known gaps

- Built-in workout definitions live in `app.js` (not DB) — edit there.
- No password-reset UI yet (Supabase dashboard can send a reset, or add
  `resetPasswordForEmail` later).
- Imported custom exercises (names not in the seed library) start with no
  picture/muscle group; use "Find picture on ExerciseDB" on the detail view.
- GIFs are hotlinked from static.exercisedb.dev per their terms; if one
  fails to load, the fallback icon shows.
