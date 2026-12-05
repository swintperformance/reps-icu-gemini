# Database connection pending

The app currently uses an explicitly labeled sample-data preview. Edits remain in memory and disappear on refresh. No production database connection, authentication, or enforced permissions have been implemented.

The user chose their existing database and confirmed that profile storage must reuse their existing `profiles` table. Connect it in Lovable **Settings → General → External Supabase → Connect**. Do not provision a new replacement database or create a duplicate profiles table.

`schema-reference.sql` is an unapplied reference for a new schema, not a safe migration for an existing database. It must be adapted after inspecting the existing tables, ownership relationships, authentication users, and policies. It has not been executed or validated against PostgreSQL.

## Connection work still required
- Inspect the existing schema and map app types to its columns.
- Inspect the existing `profiles` table and signup triggers, then integrate profile storage and signup/sign-in without creating a duplicate table; use session-aware sign-out under the managed authenticated route gate.
- Store coach/athlete authorization in `user_roles`, never editable profile fields. The signup trigger may create the initial role but user metadata must never authorize ongoing access.
- Adapt RLS and test with separate real coach and athlete sessions, including negative access cases.
- Map auth users to athlete records securely. Unclaimed coach-created athletes need a verified invitation/claim process, not client-side ownership assignment.
- Replace preview state with database reads/writes and atomic program assignment.
- Resolve assigned percentage loads in the athlete's weight unit; absent matching maxes must yield null manual weight fields.
- Persist set completion and bodyweight logs and read them back after reload.
- Configure the actual coach.reps.icu and athlete.reps.icu domains after publishing; the preview switcher is already available.

Reference RLS restricts profile ownership columns and scheduled-workout ownership columns through column-level update grants. Athletes cannot update their identity linkage, coach linkage, or authorization role. Coaches can manage only their own athlete relationships and libraries; canonical movements are shared among authenticated users and coach-managed. Program assignment copies JSONB blocks by value.