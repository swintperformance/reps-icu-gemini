CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM public, anon;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.is_coach()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = (SELECT auth.uid())
      AND role = 'coach'
  );
$$;

CREATE OR REPLACE FUNCTION private.can_access_athlete(_athlete_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = _athlete_id
      AND (
        p.id = (SELECT auth.uid())
        OR (
          p.coach_id = (SELECT auth.uid())
          AND EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = (SELECT auth.uid())
              AND ur.role = 'coach'
          )
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION private.is_coach() FROM public, anon;
GRANT EXECUTE ON FUNCTION private.is_coach() TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.can_access_athlete(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION private.can_access_athlete(uuid) TO authenticated, service_role;

-- Update policies to use private helpers
DROP POLICY IF EXISTS "Users and coaches can view accessible profiles" ON public.profiles;
CREATE POLICY "Users and coaches can view accessible profiles"
  ON public.profiles FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()) OR (coach_id = (SELECT auth.uid()) AND private.is_coach()));

DROP POLICY IF EXISTS "Users and coaches can update accessible profiles" ON public.profiles;
CREATE POLICY "Users and coaches can update accessible profiles"
  ON public.profiles FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()) OR (coach_id = (SELECT auth.uid()) AND private.is_coach()))
  WITH CHECK (id = (SELECT auth.uid()) OR (coach_id = (SELECT auth.uid()) AND private.is_coach()));

DROP POLICY IF EXISTS "View accessible athlete maxes" ON public.athlete_maxes;
CREATE POLICY "View accessible athlete maxes"
  ON public.athlete_maxes FOR SELECT TO authenticated
  USING (private.can_access_athlete(athlete_id));

DROP POLICY IF EXISTS "Insert accessible athlete maxes" ON public.athlete_maxes;
CREATE POLICY "Insert accessible athlete maxes"
  ON public.athlete_maxes FOR INSERT TO authenticated
  WITH CHECK (private.can_access_athlete(athlete_id));

DROP POLICY IF EXISTS "Update accessible athlete maxes" ON public.athlete_maxes;
CREATE POLICY "Update accessible athlete maxes"
  ON public.athlete_maxes FOR UPDATE TO authenticated
  USING (private.can_access_athlete(athlete_id))
  WITH CHECK (private.can_access_athlete(athlete_id));

DROP POLICY IF EXISTS "Delete accessible athlete maxes" ON public.athlete_maxes;
CREATE POLICY "Delete accessible athlete maxes"
  ON public.athlete_maxes FOR DELETE TO authenticated
  USING (private.can_access_athlete(athlete_id));

DROP POLICY IF EXISTS "View accessible bodyweight logs" ON public.bodyweight_logs;
CREATE POLICY "View accessible bodyweight logs"
  ON public.bodyweight_logs FOR SELECT TO authenticated
  USING (private.can_access_athlete(athlete_id));

DROP POLICY IF EXISTS "Insert accessible bodyweight logs" ON public.bodyweight_logs;
CREATE POLICY "Insert accessible bodyweight logs"
  ON public.bodyweight_logs FOR INSERT TO authenticated
  WITH CHECK (private.can_access_athlete(athlete_id));

DROP POLICY IF EXISTS "Update accessible bodyweight logs" ON public.bodyweight_logs;
CREATE POLICY "Update accessible bodyweight logs"
  ON public.bodyweight_logs FOR UPDATE TO authenticated
  USING (private.can_access_athlete(athlete_id))
  WITH CHECK (private.can_access_athlete(athlete_id));

DROP POLICY IF EXISTS "Delete accessible bodyweight logs" ON public.bodyweight_logs;
CREATE POLICY "Delete accessible bodyweight logs"
  ON public.bodyweight_logs FOR DELETE TO authenticated
  USING (private.can_access_athlete(athlete_id));

DROP POLICY IF EXISTS "Coaches insert own exercises" ON public.exercises;
CREATE POLICY "Coaches insert own exercises"
  ON public.exercises FOR INSERT TO authenticated
  WITH CHECK (coach_id = (SELECT auth.uid()) AND private.is_coach());

DROP POLICY IF EXISTS "Coaches update own exercises" ON public.exercises;
CREATE POLICY "Coaches update own exercises"
  ON public.exercises FOR UPDATE TO authenticated
  USING (coach_id = (SELECT auth.uid()) AND private.is_coach())
  WITH CHECK (coach_id = (SELECT auth.uid()) AND private.is_coach());

DROP POLICY IF EXISTS "Coaches delete own exercises" ON public.exercises;
CREATE POLICY "Coaches delete own exercises"
  ON public.exercises FOR DELETE TO authenticated
  USING (coach_id = (SELECT auth.uid()) AND private.is_coach());

DROP POLICY IF EXISTS "Coaches view own workouts" ON public.workout_library;
CREATE POLICY "Coaches view own workouts"
  ON public.workout_library FOR SELECT TO authenticated
  USING (coach_id = (SELECT auth.uid()) AND private.is_coach());

DROP POLICY IF EXISTS "Coaches insert own workouts" ON public.workout_library;
CREATE POLICY "Coaches insert own workouts"
  ON public.workout_library FOR INSERT TO authenticated
  WITH CHECK (coach_id = (SELECT auth.uid()) AND private.is_coach());

DROP POLICY IF EXISTS "Coaches update own workouts" ON public.workout_library;
CREATE POLICY "Coaches update own workouts"
  ON public.workout_library FOR UPDATE TO authenticated
  USING (coach_id = (SELECT auth.uid()) AND private.is_coach())
  WITH CHECK (coach_id = (SELECT auth.uid()) AND private.is_coach());

DROP POLICY IF EXISTS "Coaches delete own workouts" ON public.workout_library;
CREATE POLICY "Coaches delete own workouts"
  ON public.workout_library FOR DELETE TO authenticated
  USING (coach_id = (SELECT auth.uid()) AND private.is_coach());

DROP POLICY IF EXISTS "Coaches view own programs" ON public.program_templates;
CREATE POLICY "Coaches view own programs"
  ON public.program_templates FOR SELECT TO authenticated
  USING (coach_id = (SELECT auth.uid()) AND private.is_coach());

DROP POLICY IF EXISTS "Coaches insert own programs" ON public.program_templates;
CREATE POLICY "Coaches insert own programs"
  ON public.program_templates FOR INSERT TO authenticated
  WITH CHECK (coach_id = (SELECT auth.uid()) AND private.is_coach());

DROP POLICY IF EXISTS "Coaches update own programs" ON public.program_templates;
CREATE POLICY "Coaches update own programs"
  ON public.program_templates FOR UPDATE TO authenticated
  USING (coach_id = (SELECT auth.uid()) AND private.is_coach())
  WITH CHECK (coach_id = (SELECT auth.uid()) AND private.is_coach());

DROP POLICY IF EXISTS "Coaches delete own programs" ON public.program_templates;
CREATE POLICY "Coaches delete own programs"
  ON public.program_templates FOR DELETE TO authenticated
  USING (coach_id = (SELECT auth.uid()) AND private.is_coach());

DROP POLICY IF EXISTS "Coaches view own program days" ON public.program_template_days;
CREATE POLICY "Coaches view own program days"
  ON public.program_template_days FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.program_templates pt
      WHERE pt.id = program_id
        AND pt.coach_id = (SELECT auth.uid())
        AND private.is_coach()
    )
  );

DROP POLICY IF EXISTS "Coaches insert own program days" ON public.program_template_days;
CREATE POLICY "Coaches insert own program days"
  ON public.program_template_days FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.program_templates pt
      WHERE pt.id = program_id
        AND pt.coach_id = (SELECT auth.uid())
        AND private.is_coach()
    )
  );

DROP POLICY IF EXISTS "Coaches update own program days" ON public.program_template_days;
CREATE POLICY "Coaches update own program days"
  ON public.program_template_days FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.program_templates pt
      WHERE pt.id = program_id
        AND pt.coach_id = (SELECT auth.uid())
        AND private.is_coach()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.program_templates pt
      WHERE pt.id = program_id
        AND pt.coach_id = (SELECT auth.uid())
        AND private.is_coach()
    )
  );

DROP POLICY IF EXISTS "Coaches delete own program days" ON public.program_template_days;
CREATE POLICY "Coaches delete own program days"
  ON public.program_template_days FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.program_templates pt
      WHERE pt.id = program_id
        AND pt.coach_id = (SELECT auth.uid())
        AND private.is_coach()
    )
  );

DROP POLICY IF EXISTS "View accessible scheduled workouts" ON public.scheduled_workouts;
CREATE POLICY "View accessible scheduled workouts"
  ON public.scheduled_workouts FOR SELECT TO authenticated
  USING (private.can_access_athlete(athlete_id));

DROP POLICY IF EXISTS "Coaches schedule workouts for accessible athletes" ON public.scheduled_workouts;
CREATE POLICY "Coaches schedule workouts for accessible athletes"
  ON public.scheduled_workouts FOR INSERT TO authenticated
  WITH CHECK (private.is_coach() AND private.can_access_athlete(athlete_id));

DROP POLICY IF EXISTS "Update accessible scheduled workouts" ON public.scheduled_workouts;
CREATE POLICY "Update accessible scheduled workouts"
  ON public.scheduled_workouts FOR UPDATE TO authenticated
  USING (private.can_access_athlete(athlete_id))
  WITH CHECK (private.can_access_athlete(athlete_id));

DROP POLICY IF EXISTS "Coaches delete scheduled workouts for accessible athletes" ON public.scheduled_workouts;
CREATE POLICY "Coaches delete scheduled workouts for accessible athletes"
  ON public.scheduled_workouts FOR DELETE TO authenticated
  USING (private.is_coach() AND private.can_access_athlete(athlete_id));

DROP FUNCTION IF EXISTS public.has_role(uuid, public.app_role);
DROP FUNCTION IF EXISTS public.can_access_athlete(uuid);