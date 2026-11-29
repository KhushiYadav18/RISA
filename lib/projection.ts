import type { Funnel, Settings } from "./metrics";

// Projection model for the Delhi NCR edition. It is the single source of truth: the Overview page,
// the Campaigns page and the chatbot's get_metric tool all call project(), so they cannot disagree.
//
// Baseline: the FULL 2025 season (spend and attended per campaign), whatever as-of date is selected.
// For every campaign that has 2025 actuals:
//   average cost      c = spend_2025 / attended_2025
//   marginal cost     m = c x saturation_factor                      (ASSUMPTION, editable)
//   plan budget B <= spend_2025  ->  projected = B / c               (cuts lose attendees at the average cost;
//                                                                     conservative, the weakest spend is probably cut first)
//   plan budget B >  spend_2025  ->  projected = attended_2025 + (B - spend_2025) / m
// Campaigns without 2025 actuals (the two simulated ones) use their "plan attendees" input directly (ASSUMPTION).
// Paused or stopped campaigns project 0 attendees and 0 spend.
// Base case = sum of campaign projections + planned walk-ins. Capacity is checked against venue capacity.

export type ProjectionRow = {
  campaign_id: string; name: string; status: string; is_simulated: boolean;
  spend_2025: number; attended_2025: number; plan_budget_inr: number; plan_attendees: number;
  avg_cost: number | null; marginal_cost: number | null;
  projected: number; method: "scaled_up" | "cut_back" | "unchanged" | "assumption" | "excluded";
};

export type Projection = {
  rows: ProjectionRow[];
  campaigns_total: number; walk_ins: number;
  base_case: number;                 // model projection
  plan_target: number;               // sum of the editable plan-attendee inputs + walk-ins
  baseline_2025: number;             // unique visitors in the 2025 season
  stretch_target: number; gap_to_stretch: number;
  venue_capacity: number; over_capacity: boolean;
  plan_budget_total: number; total_budget: number; budget_headroom: number;
  stretch_extra_spend_lower_bound: number | null;
  assumptions: string[];
};

export function project(finalRows: Funnel[], s: Settings, baseline2025: number): Projection {
  const rows: ProjectionRow[] = finalRows.map((r) => {
    const base = {
      campaign_id: r.campaign_id, name: r.name, status: r.status, is_simulated: r.is_simulated,
      spend_2025: r.spend_inr, attended_2025: r.attended, plan_budget_inr: r.plan_budget_inr, plan_attendees: r.plan_attendees,
    };
    if (r.status === "paused" || r.status === "stopped")
      return { ...base, avg_cost: null, marginal_cost: null, projected: 0, method: "excluded" as const };
    if (r.attended > 0 && r.spend_inr > 0) {
      const avg = r.spend_inr / r.attended, marginal = avg * s.saturation_factor, B = r.plan_budget_inr;
      if (B > r.spend_inr)
        return { ...base, avg_cost: avg, marginal_cost: marginal, projected: Math.round(r.attended + (B - r.spend_inr) / marginal), method: "scaled_up" as const };
      return { ...base, avg_cost: avg, marginal_cost: marginal, projected: Math.round(B / avg), method: B === r.spend_inr ? ("unchanged" as const) : ("cut_back" as const) };
    }
    return { ...base, avg_cost: null, marginal_cost: null, projected: r.plan_attendees, method: "assumption" as const };
  });

  const campaigns_total = rows.reduce((a, r) => a + r.projected, 0);
  const base_case = campaigns_total + s.plan_walkins;
  const plan_target = rows.filter((r) => r.method !== "excluded").reduce((a, r) => a + r.plan_attendees, 0) + s.plan_walkins;
  const plan_budget_total = rows.filter((r) => r.method !== "excluded").reduce((a, r) => a + r.plan_budget_inr, 0);
  const gap = Math.max(0, s.stretch_attendees - base_case);
  const cheapest = rows.filter((r) => r.marginal_cost).reduce<number | null>((m, r) => (m === null || r.marginal_cost! < m ? r.marginal_cost! : m), null);

  return {
    rows, campaigns_total, walk_ins: s.plan_walkins, base_case, plan_target, baseline_2025: baseline2025,
    stretch_target: s.stretch_attendees, gap_to_stretch: s.stretch_attendees - base_case,
    venue_capacity: s.venue_capacity, over_capacity: base_case > s.venue_capacity,
    plan_budget_total, total_budget: s.total_budget_inr, budget_headroom: s.total_budget_inr - plan_budget_total,
    stretch_extra_spend_lower_bound: cheapest && gap > 0 ? Math.round(gap * cheapest) : null,
    assumptions: [
      `Baseline is the full 2025 season; average cost per attendee = 2025 spend / 2025 attended.`,
      `Extra budget buys attendees at average cost x ${s.saturation_factor} (saturation factor, assumption).`,
      `Budget cuts remove attendees at the average cost (conservative).`,
      `Campaigns with no 2025 actuals use their plan-attendee input as an assumption.`,
      `Paused or stopped campaigns project zero.`,
      `Planned walk-ins (${s.plan_walkins}) are an assumption.`,
    ],
  };
}
