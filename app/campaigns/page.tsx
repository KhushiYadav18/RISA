import AsOf from "@/components/AsOf";
import { createCampaign, logActivity, updateCampaign } from "@/app/actions";
import { DEFAULT_AS_OF, getFunnel, getKpis, getSettings, inr, pct } from "@/lib/metrics";
import { project } from "@/lib/projection";

export const dynamic = "force-dynamic";

export default async function Campaigns({ searchParams }: { searchParams: { asof?: string } }) {
  const asof = searchParams.asof;
  const isFull = !asof || asof === DEFAULT_AS_OF;
  const [rows, s, finalRows, finalKpis] = await Promise.all([getFunnel(asof), getSettings(), isFull ? Promise.resolve(null) : getFunnel(), getKpis()]);
  const proj = project(finalRows ?? rows, s, finalKpis.unique_visitors);
  const projected = new Map(proj.rows.map((r) => [r.campaign_id, r.projected]));
  return (
    <div className="page-stack space-y-5">
      <div className="page-header flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Campaigns</h1>
          <p className="text-sm text-muted max-w-2xl">Actual columns come from the 2025 source data. Plan budget, plan attendees and status are editable; changes save to the database and flow into every page and the Growth Assistant. "Projected attendance" recalculates from the plan budget using 2025 average cost and the saturation assumption.</p>
        </div>
        <AsOf value={searchParams.asof} />
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full">
          <thead><tr>
            {["Campaign", "Status", "Spend", "Plan budget", "Identified", "Registered", "Confirmed", "Attended", "Cost / attendee", "Show-up", "Plan attendees", "Projected attendance"].map((h) => <th key={h} className="th">{h}</th>)}
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.campaign_id}>
                <td className="td font-medium">{r.name}{r.is_simulated && <span className="ml-2 text-xs text-muted">(plan assumption)</span>}</td>
                <td className="td">{r.status}</td>
                <td className="td">{inr(r.spend_inr)}</td>
                <td className="td">{inr(r.plan_budget_inr)}</td>
                <td className="td">{r.identified.toLocaleString("en-IN")}</td>
                <td className="td">{r.registered.toLocaleString("en-IN")}</td>
                <td className="td">{r.confirmed.toLocaleString("en-IN")}</td>
                <td className="td">{r.attended.toLocaleString("en-IN")}</td>
                <td className="td">{inr(r.cpa)}</td>
                <td className="td">{pct(r.showup)}</td>
                <td className="td">{r.plan_attendees.toLocaleString("en-IN")}</td>
                <td className="td font-semibold">{(projected.get(r.campaign_id) ?? 0).toLocaleString("en-IN")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid md:grid-cols-2 gap-4">
        <form action={logActivity} className="card p-4 space-y-2">
          <h2 className="font-semibold">Log marketing activity</h2>
          <p className="text-xs text-muted">Add a day of reach and spend to a campaign. Funnel, cost per attendee, budget left, trend and the Growth Assistant all recompute from it.</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-muted col-span-2">Campaign<select name="campaign_id" required className="input">{rows.map((r) => <option key={r.campaign_id} value={r.campaign_id}>{r.name}</option>)}</select></label>
            <label className="text-xs text-muted">Date<input name="activity_date" type="date" required min="2025-01-15" max="2025-04-20" defaultValue="2025-04-20" className="input" /></label>
            <label className="text-xs text-muted">Spend ₹<input name="spend_inr" type="number" min={0} defaultValue={0} className="input" /></label>
            <label className="text-xs text-muted">Impressions<input name="impressions" type="number" min={0} defaultValue={0} className="input" /></label>
            <label className="text-xs text-muted">Clicks<input name="clicks" type="number" min={0} defaultValue={0} className="input" /></label>
            <label className="text-xs text-muted">Landing sessions<input name="sessions" type="number" min={0} defaultValue={0} className="input" /></label>
            <label className="text-xs text-muted">Registration starts<input name="reg_starts" type="number" min={0} defaultValue={0} className="input" /></label>
          </div>
          <button className="btn-solid" type="submit">Log activity</button>
        </form>
        <form action={createCampaign} className="card p-4 space-y-2">
          <h2 className="font-semibold">Add a campaign</h2>
          <p className="text-xs text-muted">New campaigns start as planned and count as plan assumptions until they have actuals. Their plan attendees feed the projection.</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-muted col-span-2">Name<input name="name" required className="input" placeholder="e.g. Hostel WhatsApp Groups" /></label>
            <label className="text-xs text-muted">Channel<input name="channel" className="input" placeholder="e.g. community" /></label>
            <label className="text-xs text-muted">Owner<input name="owner_name" className="input" /></label>
            <label className="text-xs text-muted col-span-2">Target audience<input name="target_audience" className="input" /></label>
            <label className="text-xs text-muted">Plan budget ₹<input name="plan_budget_inr" type="number" min={0} defaultValue={0} className="input" /></label>
            <label className="text-xs text-muted">Plan attendees<input name="plan_attendees" type="number" min={0} defaultValue={0} className="input" /></label>
          </div>
          <button className="btn-solid" type="submit">Add campaign</button>
        </form>
      </div>
      <div className="card p-4">
        <h2 className="font-semibold mb-3">Edit plan</h2>
        <div className="space-y-2">
          {rows.map((r) => (
            <form key={r.campaign_id} action={updateCampaign} className="grid grid-cols-2 md:grid-cols-6 gap-2 items-end">
              <input type="hidden" name="campaign_id" value={r.campaign_id} />
              <div className="md:col-span-2 text-sm font-medium">{r.name}</div>
              <label className="text-xs text-muted">Plan budget ₹<input name="plan_budget_inr" type="number" min={0} defaultValue={r.plan_budget_inr} className="input" /></label>
              <label className="text-xs text-muted">Plan attendees<input name="plan_attendees" type="number" min={0} defaultValue={r.plan_attendees} className="input" /></label>
              <label className="text-xs text-muted">Status
                <select name="status" defaultValue={r.status} className="input">{["active", "planned", "paused", "stopped"].map((o) => <option key={o}>{o}</option>)}</select>
              </label>
              <button className="btn" type="submit">Save</button>
            </form>
          ))}
        </div>
      </div>
    </div>
  );
}
