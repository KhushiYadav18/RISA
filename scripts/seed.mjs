// Loads data/clean/*.csv into Supabase. Run: npm run seed  (needs .env.local)
import { readFileSync } from "node:fs";
import { parse } from "csv-parse/sync";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local"); process.exit(1); }
const sb = createClient(url, key, { auth: { persistSession: false } });

// Order matters: campaigns first (foreign key from daily_marketing).
const jobs = [
  ["campaigns", "campaign_id"], ["targets", "effective_at"], ["daily_marketing", "activity_id"],
  ["people", "person_id"], ["engagements", "interaction_id"], ["registrations", "registration_id"],
  ["registration_history", "history_id"], ["checkins", "event_id"],
];
const num = new Set(["impressions","clicks","reached","sessions","reg_starts","spend_inr","identified_goal",
  "registration_goal","visitors_goal","marketing_budget_inr","plan_budget_inr","plan_attendees"]);

for (const [table, pk] of jobs) {
  const rows = parse(readFileSync(`data/clean/${table}.csv`), { columns: true, skip_empty_lines: true })
    .map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => {
      if (v === "") return [k, null];
      if (k === "is_simulated") return [k, v === "True" || v === "true"];
      if (num.has(k)) return [k, Number(v)];
      return [k, v];
    })));
  for (let i = 0; i < rows.length; i += 1000) {
    const { error } = await sb.from(table).upsert(rows.slice(i, i + 1000), { onConflict: pk });
    if (error) { console.error(table, error.message); process.exit(1); }
  }
  console.log(`${table}: ${rows.length} rows`);
}
console.log("Done. Verify: the Overview page should show 2,050 unique visitors as of 20 Apr 2025.");
