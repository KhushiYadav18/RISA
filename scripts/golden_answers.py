"""Independent pandas re-computation of key answers, used to test the SQL functions and the chatbot.
Run: python scripts/golden_answers.py  -> writes tests/golden_answers.json"""
import json
import pandas as pd

D = "data/clean/"
rd = lambda n, **k: pd.read_csv(D + n + ".csv", **k)
camp, dm, ppl = rd("campaigns"), rd("daily_marketing"), rd("people")
reg, rh, ck = rd("registrations"), rd("registration_history"), rd("checkins")
for df, c in [(ppl, "first_seen_at"), (reg, "registered_at"), (rh, "effective_at"), (ck, "occurred_at")]:
    df[c] = pd.to_datetime(df[c])

def funnel(as_of):
    t = pd.Timestamp(as_of + "T23:59:59+05:30")
    ext = ppl[(ppl.person_type == "external")]
    spend = dm[pd.to_datetime(dm.activity_date) <= pd.Timestamp(as_of)].groupby("campaign_id").spend_inr.sum()
    ident = ext[(ext.first_touch_source == "campaign") & (ext.first_seen_at <= t)].groupby("first_campaign_id").size()
    regs = reg[reg.registered_at <= t]
    registered = regs.groupby("campaign_id").size()
    last = rh[rh.effective_at <= t].sort_values("effective_at").groupby("registration_id").tail(1)
    conf = last[last.status == "confirmed"].merge(reg[["registration_id", "campaign_id"]], on="registration_id").groupby("campaign_id").size()
    ok = ck[(ck.result == "admitted") & (ck.verification == "verified") & (ck.occurred_at <= t) & ck.person_id.isin(ext.person_id)]
    att = ok[ok.registration_id.notna()].drop_duplicates("person_id").groupby("campaign_id").size()
    out = pd.DataFrame({"spend": spend, "identified": ident, "registered": registered, "confirmed": conf, "attended": att}).fillna(0)
    out["cpa"] = (out.spend / out.attended.where(out.attended > 0)).round(1)
    out["showup"] = (out.attended / out.confirmed.where(out.confirmed > 0)).round(3)
    out = out.join(camp.set_index("campaign_id").name)
    return out, ok.person_id.nunique(), int(len(regs)), int((last.status == "confirmed").sum())

final, visitors, regs, conf = funnel("2025-04-20")
mar, v_mar, regs_mar, conf_mar = funnel("2025-03-31")
res = {
    "as_of_2025-04-20": {"unique_visitors": visitors, "registrations": regs, "confirmed": conf,
                         "net_spend": int(final.spend.sum()), "by_campaign": final.reset_index().to_dict("records")},
    "as_of_2025-03-31": {"unique_visitors": v_mar, "registrations": regs_mar, "confirmed": conf_mar,
                         "net_spend": int(mar.spend.sum())},
}

# ---- Delhi NCR projection, recomputed independently of lib/projection.ts (defaults: saturation 1.4, walk-ins 125) ----
SAT, WALKINS, STRETCH, CAPACITY, TOTAL_BUDGET = 1.4, 125, 3300, 3500, 300000
def projection(plan_budget=None, status=None, sat=SAT):
    plan_budget, status = plan_budget or {}, status or {}
    rows, total = [], 0
    for _, c in camp.iterrows():
        cid = c.campaign_id
        budget = plan_budget.get(cid, c.plan_budget_inr)
        st = status.get(cid, c.status)
        spend = float(final.spend.get(cid, 0)); att = float(final.attended.get(cid, 0))
        if st in ("paused", "stopped"): proj = 0
        elif att > 0 and spend > 0:
            avg = spend / att
            proj = att + (budget - spend) / (avg * sat) if budget > spend else budget / avg
        else: proj = float(c.plan_attendees)
        rows.append({"campaign_id": cid, "projected": int(round(proj + 1e-9))}); total += int(round(proj + 1e-9))
    return {"by_campaign": rows, "campaigns_total": total, "base_case": total + WALKINS,
            "plan_target": int(camp.plan_attendees.sum()) + WALKINS}
res["projection_default"] = projection()
res["projection_c04_budget_40000"] = projection({"C04": 40000})
res["whatif_30000_creator_to_college"] = {"lost": 30000 / (59000/175), "gained": 30000 / ((31000/385) * SAT)}
res["whatif_60000_creator_to_college"] = {"lost": 60000 / (59000/175), "gained": 60000 / ((31000/385) * SAT)}
json.dump(res, open("tests/golden_answers.json", "w"), indent=2, default=float)
print(final.to_string()); print("visitors", visitors, "regs", regs, "confirmed", conf)
print("projection", res["projection_default"]["base_case"], res["projection_default"]["plan_target"], res["projection_c04_budget_40000"]["base_case"])
print(res["whatif_30000_creator_to_college"], res["whatif_60000_creator_to_college"])
print("--- as of 2025-03-31 ---"); print("visitors", v_mar, "regs", regs_mar, "confirmed", conf_mar, "spend", int(mar.spend.sum()))
