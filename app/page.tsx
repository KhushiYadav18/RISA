import AsOf from "@/components/AsOf";
import { FunnelBars, PlanVsActual, TrendChart } from "@/components/Charts";
import { DEFAULT_AS_OF, getCheckinRowCount, getFunnel, getKpis, getSettings, getTrend, inr, pct } from "@/lib/metrics";
import { project } from "@/lib/projection";

export const dynamic = "force-dynamic";

const fmt = (v: number) => v.toLocaleString("en-IN");
const METHOD: Record<string, string> = {
  scaled_up: "2025 attended + extra budget at marginal cost",
  cut_back: "budget / average cost (cut)",
  unchanged: "same as 2025",
  assumption: "plan input (no 2025 actuals)",
  excluded: "paused or stopped: 0",
};

function Stat({ label, value, goal, note }: { label: string; value: string; goal?: string; note?: string }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-muted">{label}</div>
      <div className="font-display text-2xl font-semibold mt-1">{value}</div>
      {goal && <div className="text-xs text-muted mt-1">{goal}</div>}
      {note && <div className="text-xs text-muted">{note}</div>}
    </div>
  );
}

export default async function Overview({ searchParams }: { searchParams: { asof?: string } }) {
  const asof = searchParams.asof;
  const isFull = !asof || asof === DEFAULT_AS_OF;
  const [k, rows, s, trend, rawCheckins, finalRows, finalKpis] = await Promise.all([
    getKpis(asof), getFunnel(asof), getSettings(), getTrend(), getCheckinRowCount(),
    isFull ? Promise.resolve(null) : getFunnel(), isFull ? Promise.resolve(null) : getKpis(),
  ]);
  const registeredAttendees = k.unique_visitors - k.walk_ins;
  const gap = k.visitors_goal !== null ? k.visitors_goal - k.unique_visitors : null;
  const funnel = [
    { stage: "Identified", value: k.identified }, { stage: "Registered", value: k.registrations },
    { stage: "Confirmed (latest status)", value: k.confirmed }, { stage: "Attended (registered)", value: registeredAttendees },
  ];
  const budgetLeft = k.budget_inr !== null ? k.budget_inr - k.net_spend_inr : null;

  // Reach-to-attendance funnel (campaign-reported activity, then people).
  const sum = (key: "impressions" | "clicks" | "sessions" | "reg_starts") => rows.reduce((a, r) => a + r[key], 0);
  const reach = [
    { stage: "Impressions", value: sum("impressions"), note: "campaign-reported, not de-duplicated" },
    { stage: "Clicks", value: sum("clicks") },
    { stage: "Landing page sessions", value: sum("sessions") },
    { stage: "Registration starts", value: sum("reg_starts") },
    { stage: "Registrations", value: k.registrations },
    { stage: "Confirmed (latest status)", value: k.confirmed },
    { stage: "Attended (registered)", value: registeredAttendees },
  ];

  const proj = project(finalRows ?? rows, s, (finalKpis ?? k).unique_visitors);
  const planVsActual = proj.rows.map((r) => ({ name: r.name, actual: r.attended_2025, projected: r.projected, plan: r.plan_attendees }));

  return (
    <div className="page-stack space-y-6">
      <div className="page-header flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Overview</h1>
          <p className="text-sm text-muted max-w-2xl">Actuals are CampusFest 2025 source data. Delhi NCR plan figures are planning assumptions and are labelled as such.</p>
        </div>
        <AsOf value={asof} />
      </div>

      <section className="card hero-card p-5 border-l-4 border-l-marigold">
        <div className="text-xs text-muted">Unique external visitors admitted and verified</div>
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <div className="font-display text-5xl font-semibold">{fmt(k.unique_visitors)}</div>
          <div className="text-sm">
            {k.visitors_goal !== null ? <>goal {fmt(k.visitors_goal)} ({k.target_version}), {gap! > 0 ? `${fmt(gap!)} short` : `${fmt(Math.abs(gap!))} over`}</> : "No target in force on this date"}
          </div>
        </div>
        <div className="text-xs text-muted mt-2">
          Includes {fmt(k.walk_ins)} walk-ins. {fmt(rawCheckins)} check-in rows in the source reduce to this count after removing denied or unverified entries, internal/staff/test people and repeat check-ins.
        </div>
      </section>

      <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat label="Identified people" value={fmt(k.identified)} goal={k.identified_goal ? `goal ${fmt(k.identified_goal)} (${pct(k.identified / k.identified_goal)})` : undefined} />
        <Stat label="Registrations" value={fmt(k.registrations)} goal={k.registration_goal ? `goal ${fmt(k.registration_goal)} (${pct(k.registrations / k.registration_goal)})` : undefined} />
        <Stat label="Confirmed (latest status)" value={fmt(k.confirmed)} note={`${pct(k.registrations ? k.confirmed / k.registrations : null)} of registrations`} />
        <Stat label="Net marketing spend" value={inr(k.net_spend_inr)} goal={k.budget_inr ? `budget ${inr(k.budget_inr)}` : undefined} note={budgetLeft !== null ? `${inr(budgetLeft)} ${budgetLeft >= 0 ? "left" : "over"}` : undefined} />
      </section>

      <section className="grid md:grid-cols-2 gap-4">
        <div className="card p-4"><h2 className="font-semibold mb-2">People funnel</h2><FunnelBars data={funnel} /></div>
        <div className="card p-4"><h2 className="font-semibold mb-2">Weekly registrations and spend</h2><TrendChart data={trend} /></div>
      </section>

      <section className="card p-4 overflow-x-auto">
        <h2 className="font-semibold">Reach to attendance funnel</h2>
        <p className="text-xs text-muted mb-3">Impressions to registration starts are campaign-reported activity counts. Registrations onward are people. The two layers are not one-to-one (a person can click many times), so read each step rate as a rough indicator.</p>
        <table className="w-full">
          <thead><tr>{["Stage", "Count", "Step conversion", "Of impressions"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody>
            {reach.map((r, i) => (
              <tr key={r.stage}>
                <td className="td font-medium">{r.stage}{r.note && <span className="ml-2 text-xs text-muted">({r.note})</span>}</td>
                <td className="td">{fmt(r.value)}</td>
                <td className="td">{i === 0 || !reach[i - 1].value ? "" : pct(r.value / reach[i - 1].value)}</td>
                <td className="td">{i === 0 || !reach[0].value ? "" : (r.value / reach[0].value * 100).toFixed(2) + "%"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Projected outcome: Delhi NCR plan</h2>
          <div className="text-xs text-muted">Edit plan budgets and status on Campaigns; saturation factor, walk-ins, stretch and capacity on Decisions. The projection recalculates.</div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mt-3 text-sm">
          <div><div className="text-xs text-muted">2025 baseline</div><div className="font-display text-xl font-semibold">{fmt(proj.baseline_2025)}</div></div>
          <div><div className="text-xs text-muted">Estimated base case</div><div className="font-display text-xl font-semibold">{fmt(proj.base_case)}</div><div className="text-xs text-muted">{proj.baseline_2025 ? `${proj.base_case >= proj.baseline_2025 ? "+" : ""}${Math.round((proj.base_case / proj.baseline_2025 - 1) * 100)}% vs baseline` : ""}</div></div>
          <div><div className="text-xs text-muted">Plan target (sum of inputs)</div><div className="font-display text-xl font-semibold">{fmt(proj.plan_target)}</div><div className="text-xs text-muted">{proj.base_case - proj.plan_target >= 0 ? "estimate is above plan by " : "estimate is below plan by "}{fmt(Math.abs(proj.base_case - proj.plan_target))}</div></div>
          <div><div className="text-xs text-muted">Stretch target (assumption)</div><div className="font-display text-xl font-semibold">{fmt(proj.stretch_target)}</div><div className="text-xs text-muted">{proj.gap_to_stretch > 0 ? `${fmt(proj.gap_to_stretch)} beyond the base case` : "covered by the base case"}</div></div>
          <div><div className="text-xs text-muted">Venue capacity (assumed)</div><div className="font-display text-xl font-semibold">{fmt(proj.venue_capacity)}</div><div className="text-xs text-muted">{proj.over_capacity ? "Base case exceeds capacity" : proj.stretch_target > proj.venue_capacity ? "Stretch exceeds capacity" : "Stretch fits"}</div></div>
        </div>
        <div className="text-xs text-muted mt-3">
          Plan budget {inr(proj.plan_budget_total)} of {inr(proj.total_budget)} ({proj.budget_headroom >= 0 ? `${inr(proj.budget_headroom)} unallocated` : `${inr(-proj.budget_headroom)} over`}).
          {proj.stretch_extra_spend_lower_bound !== null && <> Reaching the stretch would need at least {inr(proj.stretch_extra_spend_lower_bound)} more, even at the cheapest channel&apos;s marginal cost; real cost is higher as channels saturate.</>}
          {!isFull && <> The projection always uses the full 2025 season as its baseline, not the selected date.</>}
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full">
            <thead><tr>{["Campaign", "2025 spend", "Plan budget", "Avg cost / attendee", "Marginal cost", "Projected", "Plan input", "Projection basis"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>
              {proj.rows.map((r) => (
                <tr key={r.campaign_id}>
                  <td className="td font-medium">{r.name}{r.is_simulated && <span className="ml-2 text-xs text-muted">(plan assumption)</span>}</td>
                  <td className="td">{inr(r.spend_2025)}</td>
                  <td className="td">{inr(r.plan_budget_inr)}</td>
                  <td className="td">{inr(r.avg_cost)}</td>
                  <td className="td">{inr(r.marginal_cost)}</td>
                  <td className="td font-semibold">{fmt(r.projected)}</td>
                  <td className="td">{fmt(r.plan_attendees)}</td>
                  <td className="td whitespace-normal min-w-[12rem] text-xs text-muted">{METHOD[r.method]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <details className="mt-3 text-xs text-muted">
          <summary className="cursor-pointer">Planning assumptions</summary>
          <ul className="list-disc pl-5 mt-1 space-y-0.5">{proj.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
        </details>
        <div className="mt-4"><PlanVsActual data={planVsActual} /></div>
      </section>
    </div>
  );
}
