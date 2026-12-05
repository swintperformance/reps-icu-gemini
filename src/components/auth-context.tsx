import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import type { User } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import {
  normalizeRoundingIncrement,
  normalizeWeightUnit,
  resolveEffectiveRole,
  type AppRole,
  type ProfileUpdateInput,
  type UserProfile,
} from '@/lib/auth';

interface AuthContextValue {
  loading: boolean;
  user: User | null;
  profile: UserProfile | null;
  role: AppRole | null;
  isAuthenticated: boolean;
  isCoach: boolean;
  demoMode: boolean;
  setDemoMode: (enabled: boolean) => void;
  refreshProfile: () => Promise<UserProfile | null>;
  updateProfile: (input: ProfileUpdateInput) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function fetchUserProfile(user: User): Promise<UserProfile> {
  const [{ data: profileRow }, { data: roleRows }] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', user.id).maybeSingle(),
    supabase.from('user_roles').select('role').eq('user_id', user.id),
  ]);

  const roles = (roleRows ?? []).map((row) => row.role as AppRole);
  const effectiveRole = resolveEffectiveRole(roles, profileRow?.role ?? null);
  const metadataName = typeof user.user_metadata?.['full_name'] === 'string' ? user.user_metadata['full_name'] : '';
  const fallbackName = metadataName.trim() || user.email?.split('@')[0] || 'Member';

  return {
    id: user.id,
    email: profileRow?.email || user.email || '',
    fullName: profileRow?.full_name || fallbackName,
    role: effectiveRole,
    coachId: profileRow?.coach_id ?? null,
    dateOfBirth: profileRow?.date_of_birth ?? null,
    bodyweight: profileRow?.bodyweight != null ? Number(profileRow.bodyweight) : null,
    weightUnit: normalizeWeightUnit(profileRow?.weight_unit),
    weightRoundingIncrement: normalizeRoundingIncrement(profileRow?.weight_rounding_increment),
    personalToleranceThreshold:
      profileRow?.personal_tolerance_threshold != null ? Number(profileRow.personal_tolerance_threshold) : null,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [demoMode, setDemoModeState] = useState(true);

  const syncAuthUser = useCallback(async (preserveDemoToggle = false): Promise<UserProfile | null> => {
    try {
      const { data, error } = await supabase.auth.getUser();
      if (error || !data.user) {
        setUser(null);
        setProfile(null);
        setDemoModeState(true);
        return null;
      }
      const loaded = await fetchUserProfile(data.user);
      setUser(data.user);
      setProfile(loaded);
      if (!preserveDemoToggle) setDemoModeState(false);
      return loaded;
    } catch {
      setUser(null);
      setProfile(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void syncAuthUser(false);

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (!active) return;
      if (event !== 'SIGNED_IN' && event !== 'SIGNED_OUT' && event !== 'USER_UPDATED') return;
      void router.invalidate();
      if (event === 'SIGNED_OUT') {
        setUser(null);
        setProfile(null);
        setDemoModeState(true);
        setLoading(false);
        return;
      }
      void queryClient.invalidateQueries();
      void syncAuthUser(event === 'USER_UPDATED');
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [queryClient, router, syncAuthUser]);

  const refreshProfile = useCallback(async () => syncAuthUser(true), [syncAuthUser]);

  const setDemoMode = useCallback(
    (enabled: boolean) => {
      setDemoModeState(user ? enabled : true);
    },
    [user],
  );

  const updateProfile = useCallback(
    async (input: ProfileUpdateInput): Promise<{ error: string | null }> => {
      if (!user) return { error: 'Sign in to update your profile.' };
      const payload: Database['public']['Tables']['profiles']['Update'] = {};
      if (input.fullName !== undefined) payload.full_name = input.fullName.trim();
      if (input.dateOfBirth !== undefined) payload.date_of_birth = input.dateOfBirth;
      if (input.bodyweight !== undefined) payload.bodyweight = input.bodyweight;
      if (input.weightUnit !== undefined) payload.weight_unit = input.weightUnit;
      if (input.weightRoundingIncrement !== undefined) {
        payload.weight_rounding_increment = input.weightRoundingIncrement;
      }
      if (input.personalToleranceThreshold !== undefined) {
        payload.personal_tolerance_threshold = input.personalToleranceThreshold;
      }

      const { error } = await supabase.from('profiles').update(payload).eq('id', user.id);
      if (error) return { error: error.message };
      await syncAuthUser(true);
      return { error: null };
    },
    [syncAuthUser, user],
  );

  const signOut = useCallback(async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    setUser(null);
    setProfile(null);
    setDemoModeState(true);
    await navigate({ to: '/auth', replace: true });
  }, [navigate, queryClient]);

  const role = profile?.role ?? null;

  return (
    <AuthContext.Provider
      value={{
        loading,
        user,
        profile,
        role,
        isAuthenticated: Boolean(user),
        isCoach: role === 'coach',
        demoMode,
        setDemoMode,
        refreshProfile,
        updateProfile,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('AuthProvider required');
  return ctx;
}