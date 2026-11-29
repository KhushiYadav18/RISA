"use client";
import { useMemo, useState } from "react";
import { reallocate } from "@/lib/decisions";

type Row = { campaign_id: string; name: string; cpa: number | null };

// What-if: move budget between campaigns.
// ASSUMPTION (editable on this page): attendees lost = amount / source's average cost per attendee;
// attendees gained = amount / (target's average cost x saturation factor).
export default function Reallocator({ rows, saturation }: { rows: Row[]; saturation: number }) {
  const usable = rows.filter((r) => r.cpa);
  const [from, setFrom] = useState(usable.find((r) => r.name === "Paid Social")?.campaign_id ?? usable[0]?.campaign_id);
  const [to, setTo] = useState(usable.find((r) => r.name === "College Partnerships")?.campaign_id ?? usable[1]?.campaign_id);
  const [amount, setAmount] = useState(30000);
  const out = useMemo(() => {
    const f = usable.find((r) => r.campaign_id === from), t = usable.find((r) => r.campaign_id === to);
    if (!f || !t || f.campaign_id === t.campaign_id || !(amount > 0)) return null;
    return reallocate(f, t, amount, { saturation_factor: saturation });
  }, [from, to, amount, usable, saturation]);

  return (
    <div className="card p-4">
      <h2 className="font-semibold">Budget what-if</h2>
      <p className="text-xs text-muted mb-3">Uses 2025 average cost per attendee and a saturation factor of {saturation}x on the receiving channel (assumption).</p>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-2 items-end">
        <label className="text-xs text-muted">Move from<select className="input" value={from} onChange={(e) => setFrom(e.target.value)}>{usable.map((r) => <option key={r.campaign_id} value={r.campaign_id}>{r.name}</option>)}</select></label>
        <label className="text-xs text-muted">Move to<select className="input" value={to} onChange={(e) => setTo(e.target.value)}>{usable.map((r) => <option key={r.campaign_id} value={r.campaign_id}>{r.name}</option>)}</select></label>
        <label className="text-xs text-muted">Amount ₹<input type="number" min={0} step={1000} className="input" value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></label>
        <div className="text-sm">
          {out ? (
            <div><span className="font-display text-xl font-semibold">{out.net >= 0 ? "+" : ""}{Math.round(out.net)}</span> attendees
              <div className="text-xs text-muted">gain {Math.round(out.gained)}, lose {Math.round(out.lost)}</div></div>
          ) : <span className="text-xs text-muted">Pick two different campaigns with actuals and an amount above zero.</span>}
        </div>
      </div>
    </div>
  );
}
