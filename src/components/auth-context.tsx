import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import type { User } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import {
  canSwitchRoleFor,
  defaultViewRoleFor,
  normalizeRoundingIncrement,
  normalizeWeightUnit,
  resolveEffectiveRole,
  type AppRole,
  type ProfileUpdateInput,
  type UserProfile,
  type ViewRole,
} from '@/lib/auth';
import { friendlySupabaseError, isSessionMissingError } from '@/lib/supabase-errors';
import {
  attachAthleteToCoachInSupabase,
  enableCoachDashboardInSupabase,
  ensureCoachInviteCodeInSupabase,
} from '@/lib/supabase-data';

interface AuthContextValue {
  loading: boolean;
  authError: string | null;
  clearAuthError: () => void;
  user: User | null;
  profile: UserProfile | null;
  role: AppRole | null;
  activeViewRole: ViewRole;
  setActiveViewRole: (next: ViewRole) => void;
  canSwitchRole: boolean;
  isAuthenticated: boolean;
  isCoach: boolean;
  isAthlete: boolean;
  refreshProfile: () => Promise<UserProfile | null>;
  updateProfile: (input: ProfileUpdateInput) => Promise<{ error: string | null }>;
  attachToCoach: (code: string) => Promise<{ coachName: string | null; error: string | null }>;
  enableCoachDashboard: () => Promise<{ error: string | null }>;
  ensureCoachInviteCode: () => Promise<{ inviteCode: string | null; error: string | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function fetchUserProfile(
  user: User,
): Promise<{ profile: UserProfile; error: string | null }> {
  const [{ data: profileRow, error: profileError }, { data: roleRows, error: rolesError }] =
    await Promise.all([
      supabase.from('profiles').select('*').eq('id', user.id).maybeSingle(),
      supabase.from('user_roles').select('role').eq('user_id', user.id),
    ]);

  const firstError = profileError
    ? friendlySupabaseError('load your profile', profileError)
    : rolesError
      ? friendlySupabaseError('check your account permissions', rolesError)
      : null;

  const roles = (roleRows ?? []).map((row) => String(row.role));
  const effectiveRole = resolveEffectiveRole(roles, profileRow?.role ?? null);
  const metadataName = typeof user.user_metadata?.['full_name'] === 'string' ? user.user_metadata['full_name'] : '';
  const fallbackName = metadataName.trim() || user.email?.split('@')[0] || 'Member';

  return {
    profile: {
      id: user.id,
      email: profileRow?.email || user.email || '',
      fullName: profileRow?.full_name || fallbackName,
      role: effectiveRole,
      coachId: profileRow?.coach_id ?? null,
      inviteCode: (() => {
        const record = profileRow as unknown as Record<string, unknown> | null;
        const primary = record?.['invite_code'];
        if (typeof primary === 'string' && primary.trim()) return primary.trim();
        const legacy = record?.['coach_invite_code'];
        return typeof legacy === 'string' && legacy.trim() ? legacy.trim() : null;
      })(),
      coachInviteCode: (() => {
        const raw = (profileRow as unknown as Record<string, unknown> | null)?.['coach_invite_code'];
        return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
      })(),
      dateOfBirth: profileRow?.date_of_birth ?? null,
      bodyweight: profileRow?.bodyweight != null ? Number(profileRow.bodyweight) : null,
      weightUnit: normalizeWeightUnit(profileRow?.weight_unit),
      weightRoundingIncrement: normalizeRoundingIncrement(profileRow?.weight_rounding_increment),
      personalToleranceThreshold:
        profileRow?.personal_tolerance_threshold != null ? Number(profileRow.personal_tolerance_threshold) : null,
    },
    error: firstError,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [activeViewRole, setActiveViewRoleState] = useState<ViewRole>('coach');

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const syncAuthUser = useCallback(async (preserveViewRole = false): Promise<UserProfile | null> => {
    try {
      const { data, error } = await supabase.auth.getUser();
      if (error || !data.user) {
        if (error && !isSessionMissingError(error)) {
          setAuthError(friendlySupabaseError('verify your sign-in session', error));
        } else {
          setAuthError(null);
        }
        setUser(null);
        setProfile(null);
        setActiveViewRoleState('athlete');
        return null;
      }
      const { profile: loaded, error: profileLoadError } = await fetchUserProfile(data.user);
      setAuthError(profileLoadError);
      setUser(data.user);
      setProfile(loaded);
      if (!preserveViewRole || loaded.role !== 'both') {
        setActiveViewRoleState(
          defaultViewRoleFor(loaded.role, { userId: loaded.id, coachId: loaded.coachId }),
        );
      }
      return loaded;
    } catch (err) {
      setAuthError(friendlySupabaseError('load your account', err));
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
        setAuthError(null);
        setActiveViewRoleState('athlete');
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

  const role = profile?.role ?? null;
  const canSwitchRole = canSwitchRoleFor(role);

  const setActiveViewRole = useCallback(
    (next: ViewRole) => {
      if (role !== 'both') return;
      setActiveViewRoleState(next);
    },
    [role],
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

      try {
        const { error } = await supabase.from('profiles').update(payload).eq('id', user.id);
        if (error) {
          const message = friendlySupabaseError('save your profile', error);
          setAuthError(message);
          return { error: message };
        }
        setAuthError(null);
        await syncAuthUser(true);
        return { error: null };
      } catch (err) {
        const message = friendlySupabaseError('save your profile', err);
        setAuthError(message);
        return { error: message };
      }
    },
    [syncAuthUser, user],
  );

  const signOut = useCallback(async () => {
    try {
      await queryClient.cancelQueries();
      queryClient.clear();
      const { error } = await supabase.auth.signOut();
      if (error) {
        setAuthError(friendlySupabaseError('sign you out', error));
        return;
      }
      setUser(null);
      setProfile(null);
      setAuthError(null);
      setActiveViewRoleState('athlete');
      await navigate({ to: '/auth', replace: true });
    } catch (err) {
      setAuthError(friendlySupabaseError('sign you out', err));
    }
  }, [navigate, queryClient]);

  const attachToCoach = useCallback(
    async (code: string): Promise<{ coachName: string | null; error: string | null }> => {
      if (!user) return { coachName: null, error: 'Sign in to connect to a coach.' };
      const res = await attachAthleteToCoachInSupabase(code);
      if (res.error) {
        setAuthError(res.error);
        return { coachName: null, error: res.error };
      }
      setAuthError(null);
      await syncAuthUser(false);
      return { coachName: res.coachName, error: null };
    },
    [syncAuthUser, user],
  );

  const enableCoachDashboard = useCallback(async (): Promise<{ error: string | null }> => {
    if (!user) return { error: 'Sign in to enable the Coach Dashboard.' };
    const res = await enableCoachDashboardInSupabase();
    if (res.error) {
      setAuthError(res.error);
      return { error: res.error };
    }
    setAuthError(null);
    await syncAuthUser(false);
    setActiveViewRoleState('coach');
    return { error: null };
  }, [syncAuthUser, user]);

  const ensureCoachInviteCode = useCallback(async (): Promise<{
    inviteCode: string | null;
    error: string | null;
  }> => {
    if (!user || !profile) return { inviteCode: null, error: 'Sign in to access your invite code.' };
    if (profile.inviteCode) return { inviteCode: profile.inviteCode, error: null };
    const res = await ensureCoachInviteCodeInSupabase();
    if (res.error) {
      return { inviteCode: null, error: res.error };
    }
    if (res.inviteCode) {
      setProfile((prev) => (prev ? { ...prev, inviteCode: res.inviteCode } : prev));
      return { inviteCode: res.inviteCode, error: null };
    }
    return { inviteCode: profile.coachInviteCode || profile.id, error: null };
  }, [profile, user]);

  const effectiveViewRole: ViewRole =
    role === 'both'
      ? activeViewRole
      : defaultViewRoleFor(role, { userId: profile?.id ?? null, coachId: profile?.coachId ?? null });

  return (
    <AuthContext.Provider
      value={{
        loading,
        authError,
        clearAuthError,
        user,
        profile,
        role,
        activeViewRole: effectiveViewRole,
        setActiveViewRole,
        canSwitchRole,
        isAuthenticated: Boolean(user),
        isCoach: role === 'coach' || (role === 'both' && effectiveViewRole === 'coach'),
        isAthlete: role === 'athlete' || (role === 'both' && effectiveViewRole === 'athlete'),
        refreshProfile,
        updateProfile,
        attachToCoach,
        enableCoachDashboard,
        ensureCoachInviteCode,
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