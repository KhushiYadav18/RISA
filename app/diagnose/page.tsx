import AsOf from "@/components/AsOf";
import Badge from "@/components/Badge";
import { decide } from "@/lib/decisions";
import { getFunnel, getSettings, inr, pct } from "@/lib/metrics";

export const dynamic = "force-dynamic";

export default async function Diagnose({ searchParams }: { searchParams: { asof?: string } }) {
  const [rows, s] = await Promise.all([getFunnel(searchParams.asof), getSettings()]);
  const verdicts = decide(rows, s);
  const live = rows.filter((r) => r.identified > 0);
  const sumK = (k: "impressions" | "clicks" | "sessions" | "reg_starts" | "registered") => live.reduce((a, r) => a + r[k], 0);
  const top = { ctr: sumK("clicks") / Math.max(1, sumK("impressions")), ses_start: sumK("reg_starts") / Math.max(1, sumK("sessions")), start_reg: sumK("registered") / Math.max(1, sumK("reg_starts")) };
  const tot = (k: "identified" | "registered" | "confirmed" | "attended") => live.reduce((a, r) => a + r[k], 0);
  const port = { id_to_reg: tot("registered") / Math.max(1, tot("identified")), reg_to_conf: tot("confirmed") / Math.max(1, tot("registered")), showup: tot("attended") / Math.max(1, tot("confirmed")) };
  const cell = (v: number | null, base: number, d = 0) => {
    if (v === null) return <td className="td">n/a</td>;
    const rel = v / base;
    return <td className={`td ${rel < 0.9 ? "text-stop font-semibold" : rel > 1.1 ? "text-scale font-semibold" : ""}`}>{(v * 100).toFixed(d)}%</td>;
  };
  return (
    <div className="page-stack space-y-5">
      <div className="page-header flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Diagnose</h1>
          <p className="text-sm text-muted max-w-2xl">Stage conversion by campaign, from impressions to attendance, against the portfolio rate. Red means more than 10% below the portfolio, green more than 10% above. Attribution is first-touch and observational, so read gaps as leads to test, not proof of cause.</p>
        </div>
        <AsOf value={searchParams.asof} />
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full">
          <thead><tr>          {["Campaign", "Verdict", "Impressions → clicks", "Sessions → reg. starts", "Reg. starts → registered", "Identified → registered", "Registered → confirmed", "Confirmed → attended", "Cost / attendee", "Lowest-converting stage"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody>
            <tr className="bg-paper"><td className="td font-medium">Portfolio</td><td className="td" /><td className="td">{(top.ctr * 100).toFixed(1)}%</td><td className="td">{pct(top.ses_start)}</td><td className="td">{pct(top.start_reg)}</td><td className="td">{pct(port.id_to_reg)}</td><td className="td">{pct(port.reg_to_conf)}</td><td className="td">{pct(port.showup)}</td><td className="td">{inr(tot("attended") ? live.reduce((a, r) => a + r.spend_inr, 0) / tot("attended") : null)}</td><td className="td" /></tr>
            {rows.map((r) => {
              const v = verdicts.find((x) => x.campaign_id === r.campaign_id)!;
              return (
                <tr key={r.campaign_id}>
                  <td className="td font-medium">{r.name}</td>
                  <td className="td"><Badge action={v.action} /></td>
                  {cell(r.impressions ? r.clicks / r.impressions : null, top.ctr, 1)}{cell(r.sessions ? r.reg_starts / r.sessions : null, top.ses_start)}{cell(r.reg_starts ? r.registered / r.reg_starts : null, top.start_reg)}{cell(r.id_to_reg, port.id_to_reg)}{cell(r.reg_to_conf, port.reg_to_conf)}{cell(r.showup, port.showup)}
                  <td className="td">{inr(r.cpa)}</td>
                  <td className="td whitespace-normal min-w-[14rem]">{v.bottleneck ?? (v.action === "watch" ? "No actuals yet" : "None below 90% of portfolio")}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
