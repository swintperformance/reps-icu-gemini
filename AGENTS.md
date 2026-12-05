<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Application architecture
- Keep preview training state in a shared provider; it is explicitly temporary until a database is connected, never an authorization source.
- Keep training types and assignment calculations in a browser-safe domain module so template-cloning and missing-max rules can be tested independently.
- Use top-level public routes only for the sample-data preview; move private production views under the managed authenticated gate once Cloud is connected.
- Store authorization roles separately from editable athlete profiles to prevent privilege escalation.
- Inspect the existing connected database schema before applying the reference schema; never overwrite a user's existing tables blindly.
- Keep sample fixture IDs deterministic at module scope; generate new IDs only in state initializers or handlers so Worker imports stay safe.
- Resolve exercise aliases through shared domain helpers for both profile edits and assignment; saving one alias removes duplicate max keys.
- Populate percentage-of-1RM working weights across all exercise blocks with explicit weight-source tracking (`1rm` vs `manual`); never overwrite completed or manually entered sets when syncing updated athlete maxes.
- Keep mesocycle block-length windowing (3, 4, 5, or 6 weeks) and boundary-message logic in the shared domain module so program and calendar zoom views stay consistent and unit-testable.
- Deep-clone workouts at library-to-program and program-to-calendar boundaries; program-day editing never writes back to library templates or assigned sessions.
- Authenticate users through Supabase Auth with a single root `onAuthStateChange` listener (`SIGNED_IN`, `SIGNED_OUT`, `USER_UPDATED`), separate `public.user_roles` enforced via `private` schema security-definer RLS helpers, and column-restricted updates on the existing `public.profiles` table; keep sample demo data isolated behind an explicit toggle for signed-in accounts.
- Keep the supplied stress engine separate from the browser-safe training adapter, timer transitions, and zoom calculations so formulas and calendar mappings can be tested without UI dependencies.
- Aggregate logged daily stress and future plans before PMC calculation; keep full historical initialization separate from display windows to avoid resetting fitness when zooming.
- Keep mechanical chart overrides per athlete in the temporary provider; viewer role controls presentation only, never authorization.
- Keep per-session timer state and athlete tolerance settings in the temporary training provider so closing or zooming a workout does not reset its continuous clock.
- Enforce sequential active-round progression in the workout player (future rounds locked, completed rounds revisitable) and stamp per-step paused/+30s rest seconds onto sets so completed metabolic workload reflects actual pacing.
- Copy program duration onto assignments so zoom can distinguish written rest weeks from future unwritten weeks without consulting edited templates.
- Keep the mobile workout player in its own dialog scroll surface with the timer pinned at its top; render exercise-first rows using the existing sequential step cursor so visual changes preserve round locking and calendar isolation.
- Represent explicitly prescribed inter-block rests as timer steps without exercise sets; derive Time versus Weight/Reps controls through the browser-safe training helper so mobile entry modes can be tested independently.
- Open unstarted calendar sessions on a Pre-Workout Overview with a sticky duration/start header and horizontal snap-scroll mesocycle cards reusing full-contrast `SessionBlocks`; start the continuous timer only when transitioning into the active workout.
