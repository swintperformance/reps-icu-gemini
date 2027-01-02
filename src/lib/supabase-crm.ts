import { supabase } from "@/integrations/supabase/client";
import { friendlySupabaseError } from "./supabase-errors";
import {
  DEFAULT_MEMBERSHIP_TIERS,
  normalizeRpcMetricsResponse,
  type AthleteProgramAssignment,
  type CoachDashboardMetrics,
  type MembershipTier,
  type TierFilterOption,
} from "./coach-crm";
import {
  normalizeCoachAnalyticsV1Response,
  type AnalyticsGlobalFilter,
  type BillingSubView,
  type CoachAnalyticsV1Payload,
} from "./coach-analytics";

// Untyped PostgREST/RPC handles for live columns, tables, and RPCs newer than types.ts.
function restTable(name: string) {
  return (supabase as unknown as { from: (table: string) => ReturnType<typeof supabase.from> }).from(
    name,
  );
}

function callRpc(
  name: string,
  args: Record<string, unknown>,
): Promise<{ data: unknown; error: { message?: string; code?: string } | null }> {
  return (
    supabase as unknown as {
      rpc: (
        fn: string,
        params?: Record<string, unknown>,
      ) => Promise<{ data: unknown; error: { message?: string; code?: string } | null }>;
    }
  ).rpc(name, args);
}

function asTierRow(raw: unknown, idx: number): MembershipTier {
  const r = (raw ?? {}) as Record<string, unknown>;
  const monthlyRaw = r["list_price_monthly"] ?? r["monthly_price"] ?? r["list_price"];
  const centsRaw = r["list_price_cents"] ?? r["price_cents"];
  const listPriceMonthly =
    monthlyRaw !== undefined && monthlyRaw !== null
      ? Number(monthlyRaw) || 0
      : centsRaw !== undefined && centsRaw !== null
        ? (Number(centsRaw) || 0) / 100
        : 0;
  const name = String(r["name"] ?? r["label"] ?? `Tier ${idx + 1}`);
  return {
    id: String(r["id"] ?? `tier-${idx}`),
    slug: String(r["slug"] ?? name.toLowerCase().replace(/\s+/g, "_")),
    name,
    listPriceMonthly,
    sortOrder: Number(r["sort_order"] ?? idx + 1) || idx + 1,
  };
}

export async function fetchMembershipTiers(): Promise<MembershipTier[]> {
  try {
    const { data, error } = await restTable("membership_tiers")
      .select("*")
      .order("sort_order", { ascending: true });
    if (error || !Array.isArray(data) || data.length === 0) {
      return DEFAULT_MEMBERSHIP_TIERS;
    }
    return data.map(asTierRow);
  } catch {
    return DEFAULT_MEMBERSHIP_TIERS;
  }
}

export async function fetchAthleteProgramAssignments(): Promise<AthleteProgramAssignment[]> {
  try {
    const { data, error } = await restTable("athlete_program_assignments")
      .select("*")
      .order("end_date", { ascending: false });
    if (error || !Array.isArray(data)) return [];
    return data.map((raw, idx) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      return {
        id: String(r["id"] ?? `asg-${idx}`),
        athleteId: String(r["athlete_id"] ?? ""),
        programId: r["program_id"] ? String(r["program_id"]) : null,
        programTitle: String(r["program_title"] ?? r["program_name"] ?? "Assigned program"),
        startDate: r["start_date"] ? String(r["start_date"]) : null,
        endDate: r["end_date"] ? String(r["end_date"]) : null,
        status: String(r["status"] ?? "active"),
      };
    });
  } catch {
    return [];
  }
}

export async function updateAthleteActiveStatusInSupabase(params: {
  athleteId: string;
  isActive: boolean;
}): Promise<{ error: string | null }> {
  try {
    const { error } = await restTable("profiles")
      .update({ is_active: params.isActive } as never)
      .eq("id", params.athleteId);
    if (error) {
      return { error: friendlySupabaseError("update athlete active status", error) };
    }
    return { error: null };
  } catch {
    return { error: null };
  }
}

export async function updateAthleteCrmProfileInSupabase(params: {
  athleteId: string;
  fullName: string;
  email: string;
  phone: string;
  crmNotes: string;
  membershipTierId: string | null;
}): Promise<{ error: string | null }> {
  try {
    const payload: Record<string, unknown> = {
      full_name: params.fullName.trim(),
      email: params.email.trim(),
      phone: params.phone.trim() || null,
      crm_notes: params.crmNotes.trim() || null,
      membership_tier_id: params.membershipTierId || null,
    };
    const { error } = await restTable("profiles")
      .update(payload as never)
      .eq("id", params.athleteId);
    if (error) {
      return { error: friendlySupabaseError("save athlete CRM details", error) };
    }
    return { error: null };
  } catch {
    return { error: null };
  }
}

export async function fetchCoachDashboardMetricsRpc(params: {
  tierFilter: TierFilterOption | string;
  tierId: string | null;
  fallback: CoachDashboardMetrics;
}): Promise<{ metrics: CoachDashboardMetrics; error: string | null }> {
  try {
    const rpcClient = supabase as unknown as { rpc?: unknown };
    if (typeof rpcClient.rpc !== "function") {
      return { metrics: params.fallback, error: null };
    }
    const { data, error } = await callRpc("coach_dashboard_metrics", {
      p_tier_id: params.tierFilter === "All" ? null : params.tierId,
      p_tier_name: params.tierFilter === "All" ? null : params.tierFilter,
    });
    if (error || !data) {
      return {
        metrics: params.fallback,
        error: null,
      };
    }
    return {
      metrics: normalizeRpcMetricsResponse(data, params.fallback),
      error: null,
    };
  } catch {
    return { metrics: params.fallback, error: null };
  }
}

export async function fetchCoachAnalyticsV1(params: {
  filter: AnalyticsGlobalFilter;
  tierId: string | null;
  billingSubView: BillingSubView;
  startDate: string;
  endDate: string;
  fallback: CoachAnalyticsV1Payload;
}): Promise<{ analytics: CoachAnalyticsV1Payload; error: string | null }> {
  try {
    const rpcClient = supabase as unknown as { rpc?: unknown };
    if (typeof rpcClient.rpc !== "function") {
      return { analytics: params.fallback, error: null };
    }
    const { data, error } = await callRpc("coach_analytics_v1", {
      p_scope: params.filter.scope,
      p_tier_id: params.filter.scope === "tier" ? params.tierId : null,
      p_tier_name:
        params.filter.scope === "tier" && params.filter.tierFilter !== "All"
          ? params.filter.tierFilter
          : null,
      p_athlete_id:
        params.filter.scope === "athlete" && params.filter.athleteId
          ? params.filter.athleteId
          : null,
      p_exercise:
        params.filter.exercise && params.filter.exercise !== "All"
          ? params.filter.exercise
          : null,
      p_billing_period: params.billingSubView,
      p_start_date: params.startDate,
      p_end_date: params.endDate,
    });
    if (error || !data) {
      return { analytics: params.fallback, error: null };
    }
    return {
      analytics: normalizeCoachAnalyticsV1Response(data, params.fallback),
      error: null,
    };
  } catch {
    return { analytics: params.fallback, error: null };
  }
}
