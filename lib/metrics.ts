import { sb } from "./supabase";

export const DEFAULT_AS_OF = "2025-04-20"; // last day covered by the source data (IST)
export const asOfTs = (d?: string) =>
  `${d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : DEFAULT_AS_OF}T23:59:59+05:30`;

export type Funnel = {
  campaign_id: string; name: string; channel: string; status: string; is_simulated: boolean;
  plan_budget_inr: number; plan_attendees: number; spend_inr: number; impressions: number;
  clicks: number; sessions: number; reg_starts: number; identified: number; registered: number;
  confirmed: number; attended: number;
  cpa: number | null; showup: number | null; id_to_reg: number | null; reg_to_conf: number | null;
};
export type Settings = {
  cpa_scale: number; cpa_stop: number; showup_good: number; showup_min: number;
  saturation_factor: number; total_budget_inr: number; plan_walkins: number;
  stretch_attendees: number; venue_capacity: number;
};
export type Kpis = {
  identified: number; registrations: number; confirmed: number; unique_visitors: number;
  walk_ins: number; net_spend_inr: number; target_version: string | null;
  identified_goal: number | null; registration_goal: number | null; visitors_goal: number | null;
  budget_inr: number | null;
};

const n = (v: any) => (v === null || v === undefined ? 0 : Number(v));
const ratio = (a: number, b: number) => (b > 0 ? a / b : null);

export async function getFunnel(asOf?: string): Promise<Funnel[]> {
  const { data, error } = await sb().rpc("funnel_as_of", { p_as_of: asOfTs(asOf) });
  if (error) throw new Error(`funnel_as_of failed: ${error.message}`);
  return (data as any[]).map((r) => {
    const f = {
      ...r, plan_budget_inr: n(r.plan_budget_inr), plan_attendees: n(r.plan_attendees),
      spend_inr: n(r.spend_inr), impressions: n(r.impressions), clicks: n(r.clicks),
      sessions: n(r.sessions), reg_starts: n(r.reg_starts), identified: n(r.identified),
      registered: n(r.registered), confirmed: n(r.confirmed), attended: n(r.attended),
    };
    return {
      ...f, cpa: ratio(f.spend_inr, f.attended), showup: ratio(f.attended, f.confirmed),
      id_to_reg: ratio(f.registered, f.identified), reg_to_conf: ratio(f.confirmed, f.registered),
    } as Funnel;
  });
}

export async function getKpis(asOf?: string): Promise<Kpis> {
  const { data, error } = await sb().rpc("kpis_as_of", { p_as_of: asOfTs(asOf) });
  if (error) throw new Error(`kpis_as_of failed: ${error.message}`);
  const r = (data as any[])[0];
  return {
    identified: n(r.identified), registrations: n(r.registrations), confirmed: n(r.confirmed),
    unique_visitors: n(r.unique_visitors), walk_ins: n(r.walk_ins), net_spend_inr: n(r.net_spend_inr),
    target_version: r.target_version, identified_goal: r.identified_goal, registration_goal: r.registration_goal,
    visitors_goal: r.visitors_goal, budget_inr: r.budget_inr,
  };
}

export async function getSettings(): Promise<Settings> {
  const { data, error } = await sb().from("settings").select("*").eq("id", 1).single();
  if (error) throw new Error(`settings: ${error.message}`);
  const s: any = data;
  return {
    cpa_scale: n(s.cpa_scale), cpa_stop: n(s.cpa_stop), showup_good: n(s.showup_good), showup_min: n(s.showup_min),
    saturation_factor: n(s.saturation_factor), total_budget_inr: n(s.total_budget_inr),
    plan_walkins: n(s.plan_walkins), stretch_attendees: n(s.stretch_attendees), venue_capacity: n(s.venue_capacity),
  };
}

export async function getTrend() {
  const { data, error } = await sb().rpc("weekly_trend");
  if (error) throw new Error(`weekly_trend: ${error.message}`);
  return (data as any[]).map((r) => ({
    week: String(r.week).slice(5), registrations: n(r.registrations), spend: n(r.spend_inr), reg_starts: n(r.reg_starts),
  }));
}

export async function getTasks() {
  const { data, error } = await sb().from("tasks").select("*").order("created_at", { ascending: false });
  if (error) throw new Error(`tasks: ${error.message}`);
  return data as any[];
}

export async function getCheckinRowCount() {
  const { count } = await sb().from("checkins").select("*", { count: "exact", head: true });
  return count ?? 0;
}

export const inr = (v: number | null) => (v === null ? "n/a" : "₹" + Math.round(v).toLocaleString("en-IN"));
export const pct = (v: number | null) => (v === null ? "n/a" : (v * 100).toFixed(0) + "%");
