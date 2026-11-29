import AsOf from "@/components/AsOf";
import Badge from "@/components/Badge";
import Reallocator from "@/components/Reallocator";
import { taskFromVerdict, updateSettings } from "@/app/actions";
import { decide } from "@/lib/decisions";
import { getFunnel, getSettings } from "@/lib/metrics";

export const dynamic = "force-dynamic";

const NEXT: Record<string, (n: string) => { title: string; priority: string }> = {
  scale: (n) => ({ title: `Scale ${n}: add budget and widen reach`, priority: "high" }),
  change: (n) => ({ title: `Improve ${n} before adding spend`, priority: "medium" }),
  stop: (n) => ({ title: `Pause or rebuild ${n}: move budget to a scaling channel`, priority: "high" }),
};

export default async function Decisions({ searchParams }: { searchParams: { asof?: string } }) {
  const [rows, s] = await Promise.all([getFunnel(searchParams.asof), getSettings()]);
  const verdicts = decide(rows, s);
  const order = ["scale", "change", "stop", "watch"] as const;
  const f = (k: keyof typeof s, label: string, step = "1") => (
    <label className="text-xs text-muted">{label}<input name={k} type="number" step={step} min={0} defaultValue={s[k]} className="input" /></label>
  );
  return (
    <div className="page-stack space-y-5">
      <div className="page-header flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Decisions</h1>
          <p className="text-sm text-muted max-w-2xl">Scale, improve or pause verdicts come from the thresholds below. Change a threshold and every verdict, and the Growth Assistant's recommendations, change with it.</p>
        </div>
        <AsOf value={searchParams.asof} />
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        {order.flatMap((a) => verdicts.filter((v) => v.action === a)).map((v) => (
          <div key={v.campaign_id} className="card p-4">
            <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">{v.name}</h3><Badge action={v.action} /></div>
            <ul className="mt-2 text-sm space-y-1 list-disc pl-5">{v.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
            {v.action !== "watch" && (
              <form action={taskFromVerdict} className="mt-3">
                <input type="hidden" name="campaign_id" value={v.campaign_id} />
                <input type="hidden" name="title" value={NEXT[v.action](v.name).title} />
                <input type="hidden" name="priority" value={NEXT[v.action](v.name).priority} />
                <input type="hidden" name="description" value={v.reasons.join(" ")} />
                <button className="btn" type="submit">Create task</button>
              </form>
            )}
          </div>
        ))}
      </div>

      <Reallocator rows={rows.map((r) => ({ campaign_id: r.campaign_id, name: r.name, cpa: r.cpa }))} saturation={s.saturation_factor} />

      <form action={updateSettings} className="card p-4">
        <h2 className="font-semibold mb-1">Thresholds and assumptions</h2>
        <p className="text-xs text-muted mb-3">Saturation factor, venue capacity, stretch target and planned walk-ins are assumptions, not sourced data.</p>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {f("cpa_scale", "Scale if cost / attendee ≤ ₹")}{f("cpa_stop", "Stop if cost / attendee ≥ ₹")}
          {f("showup_good", "Good show-up (0 to 1)", "0.01")}{f("showup_min", "Show-up floor (0 to 1)", "0.01")}
          {f("saturation_factor", "Saturation factor", "0.1")}{f("total_budget_inr", "Total plan budget ₹")}
          {f("plan_walkins", "Planned walk-ins")}{f("stretch_attendees", "Stretch target")}{f("venue_capacity", "Venue capacity")}
        </div>
        <button className="btn-solid mt-3" type="submit">Save thresholds</button>
      </form>
    </div>
  );
}
