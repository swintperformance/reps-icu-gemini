DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'app_role' AND n.nspname = 'public'
  ) THEN
    CREATE TYPE public.app_role AS ENUM ('coach', 'athlete');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);

GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own roles"
  ON public.user_roles
  FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id
      AND role = _role
  );
$$;

CREATE OR REPLACE FUNCTION public.can_access_athlete(_athlete_id uuid)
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
        OR (p.coach_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'coach'))
      )
  );
$$;

REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.can_access_athlete(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_access_athlete(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  selected_role public.app_role;
  resolved_name text;
BEGIN
  selected_role := CASE
    WHEN lower(coalesce(new.raw_user_meta_data->>'role', '')) = 'coach' THEN 'coach'::public.app_role
    ELSE 'athlete'::public.app_role
  END;

  resolved_name := coalesce(
    nullif(trim(coalesce(new.raw_user_meta_data->>'full_name', '')), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'New Athlete'
  );

  INSERT INTO public.user_roles (user_id, role)
  VALUES (new.id, selected_role)
  ON CONFLICT (user_id, role) DO NOTHING;

  INSERT INTO public.profiles (id, email, full_name, role, coach_id, weight_unit, weight_rounding_increment)
  VALUES (
    new.id,
    coalesce(new.email, ''),
    resolved_name,
    selected_role::text,
    CASE WHEN selected_role = 'coach' THEN new.id ELSE NULL END,
    'lb',
    5
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN new;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM public, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- Reuse existing public.profiles table with column-restricted updates
REVOKE ALL ON public.profiles FROM anon, authenticated;
GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (full_name, date_of_birth, bodyweight, weight_unit, weight_rounding_increment, personal_tolerance_threshold) ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;

CREATE INDEX IF NOT EXISTS profiles_coach_id_idx ON public.profiles (coach_id);

CREATE POLICY "Users and coaches can view accessible profiles"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (
    id = (SELECT auth.uid())
    OR (coach_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'coach'))
  );

CREATE POLICY "Users and coaches can update accessible profiles"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (
    id = (SELECT auth.uid())
    OR (coach_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'coach'))
  )
  WITH CHECK (
    id = (SELECT auth.uid())
    OR (coach_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'coach'))
  );

-- athlete_maxes
GRANT SELECT, INSERT, UPDATE, DELETE ON public.athlete_maxes TO authenticated;
GRANT ALL ON public.athlete_maxes TO service_role;
CREATE INDEX IF NOT EXISTS athlete_maxes_athlete_id_idx ON public.athlete_maxes (athlete_id);

CREATE POLICY "View accessible athlete maxes"
  ON public.athlete_maxes FOR SELECT TO authenticated
  USING (public.can_access_athlete(athlete_id));
CREATE POLICY "Insert accessible athlete maxes"
  ON public.athlete_maxes FOR INSERT TO authenticated
  WITH CHECK (public.can_access_athlete(athlete_id));
CREATE POLICY "Update accessible athlete maxes"
  ON public.athlete_maxes FOR UPDATE TO authenticated
  USING (public.can_access_athlete(athlete_id))
  WITH CHECK (public.can_access_athlete(athlete_id));
CREATE POLICY "Delete accessible athlete maxes"
  ON public.athlete_maxes FOR DELETE TO authenticated
  USING (public.can_access_athlete(athlete_id));

-- bodyweight_logs
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bodyweight_logs TO authenticated;
GRANT ALL ON public.bodyweight_logs TO service_role;
CREATE INDEX IF NOT EXISTS bodyweight_logs_athlete_id_idx ON public.bodyweight_logs (athlete_id);

CREATE POLICY "View accessible bodyweight logs"
  ON public.bodyweight_logs FOR SELECT TO authenticated
  USING (public.can_access_athlete(athlete_id));
CREATE POLICY "Insert accessible bodyweight logs"
  ON public.bodyweight_logs FOR INSERT TO authenticated
  WITH CHECK (public.can_access_athlete(athlete_id));
CREATE POLICY "Update accessible bodyweight logs"
  ON public.bodyweight_logs FOR UPDATE TO authenticated
  USING (public.can_access_athlete(athlete_id))
  WITH CHECK (public.can_access_athlete(athlete_id));
CREATE POLICY "Delete accessible bodyweight logs"
  ON public.bodyweight_logs FOR DELETE TO authenticated
  USING (public.can_access_athlete(athlete_id));

-- exercises
GRANT SELECT, INSERT, UPDATE, DELETE ON public.exercises TO authenticated;
GRANT ALL ON public.exercises TO service_role;
CREATE INDEX IF NOT EXISTS exercises_coach_id_idx ON public.exercises (coach_id);

CREATE POLICY "View global or coach exercises"
  ON public.exercises FOR SELECT TO authenticated
  USING (
    coach_id IS NULL
    OR coach_id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid()) AND p.coach_id = exercises.coach_id
    )
  );
CREATE POLICY "Coaches insert own exercises"
  ON public.exercises FOR INSERT TO authenticated
  WITH CHECK (coach_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'coach'));
CREATE POLICY "Coaches update own exercises"
  ON public.exercises FOR UPDATE TO authenticated
  USING (coach_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'coach'))
  WITH CHECK (coach_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'coach'));
CREATE POLICY "Coaches delete own exercises"
  ON public.exercises FOR DELETE TO authenticated
  USING (coach_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'coach'));

-- workout_library
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workout_library TO authenticated;
GRANT ALL ON public.workout_library TO service_role;
CREATE INDEX IF NOT EXISTS workout_library_coach_id_idx ON public.workout_library (coach_id);

CREATE POLICY "Coaches view own workouts"
  ON public.workout_library FOR SELECT TO authenticated
  USING (coach_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'coach'));
CREATE POLICY "Coaches insert own workouts"
  ON public.workout_library FOR INSERT TO authenticated
  WITH CHECK (coach_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'coach'));
CREATE POLICY "Coaches update own workouts"
  ON public.workout_library FOR UPDATE TO authenticated
  USING (coach_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'coach'))
  WITH CHECK (coach_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'coach'));
CREATE POLICY "Coaches delete own workouts"
  ON public.workout_library FOR DELETE TO authenticated
  USING (coach_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'coach'));

-- program_templates
GRANT SELECT, INSERT, UPDATE, DELETE ON public.program_templates TO authenticated;
GRANT ALL ON public.program_templates TO service_role;
CREATE INDEX IF NOT EXISTS program_templates_coach_id_idx ON public.program_templates (coach_id);

CREATE POLICY "Coaches view own programs"
  ON public.program_templates FOR SELECT TO authenticated
  USING (coach_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'coach'));
CREATE POLICY "Coaches insert own programs"
  ON public.program_templates FOR INSERT TO authenticated
  WITH CHECK (coach_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'coach'));
CREATE POLICY "Coaches update own programs"
  ON public.program_templates FOR UPDATE TO authenticated
  USING (coach_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'coach'))
  WITH CHECK (coach_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'coach'));
CREATE POLICY "Coaches delete own programs"
  ON public.program_templates FOR DELETE TO authenticated
  USING (coach_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'coach'));

-- program_template_days
GRANT SELECT, INSERT, UPDATE, DELETE ON public.program_template_days TO authenticated;
GRANT ALL ON public.program_template_days TO service_role;
CREATE INDEX IF NOT EXISTS program_template_days_program_id_idx ON public.program_template_days (program_id);

CREATE POLICY "Coaches view own program days"
  ON public.program_template_days FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.program_templates pt
      WHERE pt.id = program_id
        AND pt.coach_id = (SELECT auth.uid())
        AND public.has_role((SELECT auth.uid()), 'coach')
    )
  );
CREATE POLICY "Coaches insert own program days"
  ON public.program_template_days FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.program_templates pt
      WHERE pt.id = program_id
        AND pt.coach_id = (SELECT auth.uid())
        AND public.has_role((SELECT auth.uid()), 'coach')
    )
  );
CREATE POLICY "Coaches update own program days"
  ON public.program_template_days FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.program_templates pt
      WHERE pt.id = program_id
        AND pt.coach_id = (SELECT auth.uid())
        AND public.has_role((SELECT auth.uid()), 'coach')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.program_templates pt
      WHERE pt.id = program_id
        AND pt.coach_id = (SELECT auth.uid())
        AND public.has_role((SELECT auth.uid()), 'coach')
    )
  );
CREATE POLICY "Coaches delete own program days"
  ON public.program_template_days FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.program_templates pt
      WHERE pt.id = program_id
        AND pt.coach_id = (SELECT auth.uid())
        AND public.has_role((SELECT auth.uid()), 'coach')
    )
  );

-- scheduled_workouts
GRANT SELECT, INSERT, UPDATE, DELETE ON public.scheduled_workouts TO authenticated;
GRANT ALL ON public.scheduled_workouts TO service_role;
CREATE INDEX IF NOT EXISTS scheduled_workouts_athlete_id_idx ON public.scheduled_workouts (athlete_id);

CREATE POLICY "View accessible scheduled workouts"
  ON public.scheduled_workouts FOR SELECT TO authenticated
  USING (public.can_access_athlete(athlete_id));
CREATE POLICY "Coaches schedule workouts for accessible athletes"
  ON public.scheduled_workouts FOR INSERT TO authenticated
  WITH CHECK (
    public.has_role((SELECT auth.uid()), 'coach')
    AND public.can_access_athlete(athlete_id)
  );
CREATE POLICY "Update accessible scheduled workouts"
  ON public.scheduled_workouts FOR UPDATE TO authenticated
  USING (public.can_access_athlete(athlete_id))
  WITH CHECK (public.can_access_athlete(athlete_id));
CREATE POLICY "Coaches delete scheduled workouts for accessible athletes"
  ON public.scheduled_workouts FOR DELETE TO authenticated
  USING (
    public.has_role((SELECT auth.uid()), 'coach')
    AND public.can_access_athlete(athlete_id)
  );