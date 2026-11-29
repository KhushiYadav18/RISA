"""Clean the provided Attendee_Dataset.xlsx into load-ready CSVs.

Usage: python scripts/prepare_data.py [path/to/Attendee_Dataset.xlsx]
Outputs: data/clean/*.csv and data/clean/cleaning_report.json

Rules (documented in README):
  1. Exact repeated rows (same stable ID after import retry) are dropped by ID.
  2. Timestamps are IST (+05:30), written as ISO-8601 with offset.
  3. Nothing else is deleted here: non-external people, denied/pending check-ins and
     refund rows (negative spend) stay in the tables. The SQL functions filter them,
     so the filters are visible, auditable and can be changed without reloading data.
"""
import json, sys
from pathlib import Path
import pandas as pd

SRC = Path(sys.argv[1] if len(sys.argv) > 1 else "data/raw/Attendee_Dataset.xlsx")
OUT = Path("data/clean"); OUT.mkdir(parents=True, exist_ok=True)
x = pd.ExcelFile(SRC)
rep = {}

def dedupe(df, key, name):
    before = len(df)
    out = df.drop_duplicates(subset=[key]).copy()
    rep[f"{name}_duplicate_rows_dropped"] = before - len(out)
    return out

def ts(s):
    return pd.to_datetime(s).dt.strftime("%Y-%m-%dT%H:%M:%S+05:30")

# ---- campaigns (+ simulated plan layer for the Delhi NCR edition) ----
c = x.parse("Campaigns")
plan = {  # campaign_id: (plan_budget_inr, plan_attendees)  -- SIMULATED ASSUMPTIONS
    "C01": (60000, 475), "C02": (40000, 260), "C03": (25000, 150), "C04": (60000, 460),
    "C05": (30000, 350), "C06": (15000, 205), "C07": (20000, 195),
}
camp = pd.DataFrame({
    "campaign_id": c.campaign_id, "name": c.campaign_name, "channel": c.channel,
    "owner_name": c.owner_name, "target_audience": c.target_audience,
    "planned_start_at": ts(c.planned_start_at), "planned_end_at": ts(c.planned_end_at),
    "status": "active", "is_simulated": False,
})
camp["plan_budget_inr"] = camp.campaign_id.map(lambda k: plan[k][0])
camp["plan_attendees"] = camp.campaign_id.map(lambda k: plan[k][1])
sim = pd.DataFrame([
    ["C08", "Confirmed Attendee Follow-up", "retention", "Meera Iyer",
     "Confirmed and waitlisted registrants who have not yet checked in",
     "", "", "planned", True, 15000, 150],
    ["C09", "Partner Benefit Campaign", "sponsor_perk", "Nisha Rao",
     "Prospective attendees who unlock a partner-funded perk by registering",
     "", "", "planned", True, 10000, 80],
], columns=camp.columns)
camp = pd.concat([camp, sim], ignore_index=True)
camp.to_csv(OUT / "campaigns.csv", index=False)

# ---- targets ----
t = x.parse("Targets")
pd.DataFrame({
    "effective_at": ts(t.effective_at), "identified_goal": t.identified_external_people_goal,
    "registration_goal": t.registration_goal, "visitors_goal": t.unique_external_visitors_goal,
    "marketing_budget_inr": t.marketing_budget_inr, "version": t.target_version,
}).to_csv(OUT / "targets.csv", index=False)

# ---- daily marketing ----
d = dedupe(x.parse("Daily Marketing"), "activity_id", "daily_marketing")
rep["negative_spend_rows_kept_as_refunds"] = int((d.marketing_spend_inr < 0).sum())
pd.DataFrame({
    "activity_id": d.activity_id, "campaign_id": d.campaign_id,
    "activity_date": pd.to_datetime(d.activity_date).dt.strftime("%Y-%m-%d"),
    "impressions": d.impressions, "clicks": d.clicks, "reached": d.reported_reach,
    "sessions": d.landing_page_sessions, "reg_starts": d.registration_starts,
    "spend_inr": d.marketing_spend_inr, "platform": d.platform,
}).to_csv(OUT / "daily_marketing.csv", index=False)

# ---- people ----
p = dedupe(x.parse("People"), "person_id", "people")
pd.DataFrame({
    "person_id": p.person_id, "person_type": p.person_type,
    "first_seen_at": ts(p.first_seen_at), "first_touch_source": p.first_touch_source,
    "first_campaign_id": p.first_campaign_id,
}).to_csv(OUT / "people.csv", index=False)

# ---- engagements ----
e = dedupe(x.parse("Interest and Engagement"), "interaction_id", "engagements")
pd.DataFrame({
    "interaction_id": e.interaction_id, "person_id": e.person_id, "campaign_id": e.campaign_id,
    "occurred_at": ts(e.occurred_at), "event_type": e.event_type,
}).to_csv(OUT / "engagements.csv", index=False)

# ---- registrations + history ----
r = dedupe(x.parse("Registrations"), "registration_id", "registrations")
pd.DataFrame({
    "registration_id": r.registration_id, "person_id": r.person_id, "campaign_id": r.campaign_id,
    "registered_at": ts(r.registered_at),
}).to_csv(OUT / "registrations.csv", index=False)
h = dedupe(x.parse("Registration History"), "history_id", "registration_history")
pd.DataFrame({
    "history_id": h.history_id, "registration_id": h.registration_id,
    "effective_at": ts(h.effective_at), "status": h.status,
}).to_csv(OUT / "registration_history.csv", index=False)

# ---- check-ins ----
k = dedupe(x.parse("Check-ins"), "event_id", "checkins")
pd.DataFrame({
    "event_id": k.event_id, "person_id": k.person_id, "registration_id": k.registration_id,
    "campaign_id": k.campaign_id, "occurred_at": ts(k.occurred_at), "result": k.result,
    "verification": k.verification, "source": k.source,
}).to_csv(OUT / "checkins.csv", index=False)

# ---- verification of the headline baseline (independent of SQL) ----
ext = set(p[p.person_type == "external"].person_id)
ok = k[(k.result == "admitted") & (k.verification == "verified") & k.person_id.isin(ext)]
latest = h.sort_values("effective_at").groupby("registration_id").tail(1)
rep.update({
    "raw_checkin_rows": int(len(x.parse("Check-ins"))),
    "unique_external_verified_attendees": int(ok.person_id.nunique()),
    "registered_attendees": int(ok[ok.registration_id.notna()].person_id.nunique()),
    "walk_in_attendees": int(ok[ok.registration_id.isna()].person_id.nunique()),
    "registrations": int(len(r)),
    "confirmed_latest_status": int((latest.status == "confirmed").sum()),
    "net_spend_inr": int(d.marketing_spend_inr.sum()),
    "identified_external_campaign_people": int(((p.person_type == "external") & (p.first_touch_source == "campaign")).sum()),
})
(OUT / "cleaning_report.json").write_text(json.dumps(rep, indent=2))
print(json.dumps(rep, indent=2))
