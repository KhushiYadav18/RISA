import type { Funnel, Settings } from "./metrics";

export type Verdict = {
  campaign_id: string; name: string; action: "scale" | "change" | "stop" | "watch";
  reasons: string[]; bottleneck: string | null; cpa: number | null; showup: number | null;
};

const STAGES: { key: "id_to_reg" | "reg_to_conf" | "showup"; label: string }[] = [
  { key: "id_to_reg", label: "identified → registered" },
  { key: "reg_to_conf", label: "registered → confirmed" },
  { key: "showup", label: "confirmed → attended" },
];

// Rule engine behind the Decisions page and the chatbot's recommendations.
// Thresholds come from the `settings` table, so changing them changes the verdicts.
export function decide(rows: Funnel[], s: Settings): Verdict[] {
  const live = rows.filter((r) => r.identified > 0 || r.attended > 0);
  const sum = (k: keyof Funnel) => live.reduce((a, r) => a + (r[k] as number), 0);
  const portfolio = {
    id_to_reg: sum("registered") / Math.max(1, sum("identified")),
    reg_to_conf: sum("confirmed") / Math.max(1, sum("registered")),
    showup: sum("attended") / Math.max(1, sum("confirmed")),
  };
  return rows.map((r) => {
    const base = { campaign_id: r.campaign_id, name: r.name, cpa: r.cpa, showup: r.showup };
    if (r.identified === 0 && r.attended === 0)
      return { ...base, action: "watch" as const, bottleneck: null, reasons: ["Planned campaign with no actuals yet; judge it after its first two weeks of data."] };

    // weakest stage relative to the portfolio
    let worst: { label: string; rel: number } | null = null;
    for (const st of STAGES) {
      const v = r[st.key]; if (v === null) continue;
      const rel = v / portfolio[st.key];
      if (!worst || rel < worst.rel) worst = { label: st.label, rel };
    }
    const bottleneck = worst && worst.rel < 0.9 ? `${worst.label} (${Math.round(worst.rel * 100)}% of portfolio rate)` : null;
    const reasons: string[] = [];
    const cpa = r.cpa, su = r.showup;
    if (cpa !== null) reasons.push(`Cost per attendee ₹${Math.round(cpa)} (scale ≤ ₹${s.cpa_scale}, stop ≥ ₹${s.cpa_stop}).`);
    if (su !== null) reasons.push(`Show-up of confirmed ${Math.round(su * 100)}% (good ≥ ${Math.round(s.showup_good * 100)}%, floor ${Math.round(s.showup_min * 100)}%).`);
    if (bottleneck) reasons.push(`Main conversion gap: ${bottleneck}.`);

    if (cpa !== null && su !== null && cpa <= s.cpa_scale && su >= s.showup_good)
      return { ...base, action: "scale" as const, bottleneck, reasons };
    if (cpa !== null && su !== null && cpa >= s.cpa_stop && su < s.showup_min)
      return { ...base, action: "stop" as const, bottleneck, reasons };
    return { ...base, action: "change" as const, bottleneck, reasons };
  });
}

// What-if: move budget from one campaign to another.
// ASSUMPTION: attendees lost = amount / average cost of the source;
// attendees gained = amount / (average cost of the target x saturation_factor).
export function reallocate(from: { cpa: number | null }, to: { cpa: number | null }, amount: number, s: Pick<Settings, "saturation_factor">) {
  if (!from.cpa || !to.cpa) return null;
  const lost = amount / from.cpa;
  const gained = amount / (to.cpa * s.saturation_factor);
  return { lost, gained, net: gained - lost };
}
