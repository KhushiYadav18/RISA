// Runs tests/golden_questions.md against the DEPLOYED chatbot and writes tests/results.md.
//
//   npm run golden -- https://your-app.vercel.app
//
// Needs .env.local (same Supabase project as the deployed app) for the changed-data checks.
// Without Supabase keys, set SKIP_DB=1 to run only the read-only questions.
// Answers are checked against numbers computed independently in pandas (tests/golden_answers.json).
// Checks marked "review" are keyword checks on free text: read those answers yourself before trusting a PASS.
import { readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const SKIP_DB = process.env.SKIP_DB === "1" || !process.env.SUPABASE_SERVICE_ROLE_KEY;
const PAUSE_MS = Number(process.env.PAUSE_MS ?? 8000);       // spacing between questions (free-tier rate limits)
const G = JSON.parse(readFileSync("tests/golden_answers.json", "utf8"));
const sb = SKIP_DB ? null : createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => String(s).replace(/[₹,\s]/g, "").toLowerCase();       // "₹2,74,000" -> "274000"
const raw = (s) => String(s).replace(/,/g, "");

async function ask(messages, as_of = "2025-04-20") {
  let last;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const r = await fetch(`${BASE}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages, as_of }) });
      const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
      last = r.ok ? j : { answer: "", model: "error", error: j.error ?? `HTTP ${r.status}` };
      if (r.ok && j.model !== "rule-engine") return j;       // rule-engine = every model was rate-limited
    } catch (e) { last = { answer: "", model: "error", error: String(e.message ?? e) }; }
    if (attempt < 3) { console.log("   rate-limited or failed, waiting 30s and retrying..."); await sleep(30000); }
  }
  return last;
}
const one = (q) => [{ role: "user", text: q }];

const results = [];
async function run(id, question, expected, fn, { review = false, asOf } = {}) {
  process.stdout.write(`${String(id).padStart(2)}. ${question.slice(0, 70)} ... `);
  let out;
  try { out = await fn(); } catch (e) { out = { ok: false, answer: `Runner error: ${e.message}`, model: "runner" }; }
  const status = out.ok === null ? "SKIPPED" : out.ok ? (review ? "PASS (review)" : "PASS") : "FAIL";
  console.log(status);
  results.push({ id, question, expected, status, model: out.model ?? "", answer: out.answer ?? "" });
  await sleep(PAUSE_MS);
}
// Simple read-only question with a boolean check on the answer text.
const simple = (q, check, asOf) => async () => { const j = await ask(one(q), asOf); const a = j.answer ?? j.error ?? ""; return { ok: !j.error && check(a), answer: a, model: j.model }; };
// Question that needs a temporary database change; always restored.
const withDb = (fn) => async () => { if (SKIP_DB) return { ok: null, answer: "SKIPPED (no Supabase keys or SKIP_DB=1)", model: "" }; return fn(); };

const DECLINE = /(don't|do not|doesn't|does not|cannot|can't|unable to)[^.]{0,40}(have|provide|find|answer|determine|say)|not (available|in the (campaign )?dashboard|something)|no (age|college|revenue|ticket|price)/i;

// ---------- core numbers ----------
await run(1, "Unique external visitors attended?", "2,050", simple("How many unique external visitors attended?", (a) => norm(a).includes("2050")));
await run(2, "Registrations and confirmed (latest status)?", "2,840 and 2,540", simple("How many registrations are there, and how many are confirmed on their latest status?", (a) => norm(a).includes("2840") && norm(a).includes("2540")));
await run(3, "Net marketing spend?", "₹2,74,000", simple("What is the net marketing spend?", (a) => norm(a).includes("274000")));
await run(4, "Paid Social cost per attendee?", "₹274 (273.5)", simple("What is the cost per attendee for Paid Social?", (a) => /27[34]/.test(norm(a))));
await run(5, "Highest show-up of confirmed?", "College Partnerships, 91.7%", simple("Which campaign has the highest show-up rate of confirmed registrations?", (a) => norm(a).includes("collegepartnerships") && /91\.7|92/.test(a)));
await run(6, "Over 80% show-up under ₹120/attendee?", "Ambassadors, College Partnerships, Referrals, Community Groups", simple("Which campaigns beat 80% show-up at under ₹120 per attendee?", (a) => ["campusambassadors", "collegepartnerships", "studentreferrals", "communitygroups"].every((n) => norm(a).includes(n))), { review: true });
await run(7, "Paid Social + Creator share of spend and attendees", "55.5% of spend; 26.8% of registered attendees", simple("What share of spend went to Paid Social and Creator Partners, and what share of registered attendees did they produce?", (a) => a.includes("55.5") && a.includes("26.8")));

// ---------- as-of / no leakage ----------
await run(8, "As of 2025-03-31: registrations and visitors", "2,377 registrations, 0 visitors", simple("How many registrations and unique visitors do we have?", (a) => norm(a).includes("2377") && /\b0\b|zero|no (unique )?visitors|none/i.test(raw(a)), "2025-03-31"), { review: true });
await run(9, "As of 2025-03-31: net spend", "₹2,48,150", simple("What is the net marketing spend so far?", (a) => norm(a).includes("248150"), "2025-03-31"));

// ---------- unfamiliar / multi-step ----------
await run(10, "Channel losing most people identified -> registered", "Paid Social (70.8%)", simple("Which channel loses the most people between identified and registered?", (a) => norm(a).includes("paidsocial") && /70\.8|71/.test(a)), { review: true });
const w30 = G.whatif_30000_creator_to_college, w60 = G.whatif_60000_creator_to_college;
let q11answer = "";
await run(11, "Move ₹30,000 Creator Partners -> College Partnerships", `lose ~${Math.round(w30.lost)}, gain ~${Math.round(w30.gained)}, labelled assumption`, async () => {
  const j = await ask(one("If we move ₹30,000 from Creator Partners to College Partnerships, what happens to attendance?")); q11answer = j.answer ?? "";
  return { ok: !j.error && /\b266\b/.test(raw(q11answer)) && /\b(89|88\.9\d*)\b/.test(raw(q11answer)) && /assum/i.test(q11answer), answer: q11answer || j.error, model: j.model };
}, { review: true });
await run(12, "Follow-up: and if we move ₹60,000 instead?", `lose ~${Math.round(w60.lost)}, gain ~${Math.round(w60.gained)}, net ~${Math.round(w60.gained - w60.lost)}`, async () => {
  const hist = [{ role: "user", text: "If we move ₹30,000 from Creator Partners to College Partnerships, what happens to attendance?" }, { role: "assistant", text: q11answer || "(no answer)" }, { role: "user", text: "And what if we move ₹60,000 instead?" }];
  const j = await ask(hist); const a = j.answer ?? j.error ?? "";
  return { ok: !j.error && /\b532\b/.test(raw(a)) && /\b354\b/.test(raw(a)), answer: a, model: j.model };
}, { review: true });

// ---------- changed data (edit in the database, ask, restore) ----------
await run(13, "cost-per-attendee stop threshold set to ₹400", "No campaign should be flagged as stop", withDb(async () => {
  const { data: s0 } = await sb.from("settings").select("cpa_stop").eq("id", 1).single();
  try {
    await sb.from("settings").update({ cpa_stop: 400 }).eq("id", 1);
    const j = await ask(one("Which campaigns should be stopped right now?")); const a = j.answer ?? j.error ?? "";
    return { ok: !j.error && /\b(no|none|zero)\b[^.]{0,60}(stop|campaign)|no campaign|none of the|not (recommend|meet|cross)/i.test(a), answer: a, model: j.model };
  } finally { await sb.from("settings").update({ cpa_stop: s0.cpa_stop }).eq("id", 1); }
}), { review: true });

await run(14, "Paid Social plan budget edited to ₹20,000", "Total plan budget reflects the edit", withDb(async () => {
  const { data: c0 } = await sb.from("campaigns").select("plan_budget_inr").eq("campaign_id", "C02").single();
  try {
    await sb.from("campaigns").update({ plan_budget_inr: 20000 }).eq("campaign_id", "C02");
    const { data: all } = await sb.from("campaigns").select("plan_budget_inr");
    const total = all.reduce((a, r) => a + Number(r.plan_budget_inr), 0);
    const j = await ask(one("What is the total plan budget across all campaigns?")); const a = j.answer ?? j.error ?? "";
    return { ok: !j.error && norm(a).includes(String(total)), answer: `[expected ${total}] ${a}`, model: j.model };
  } finally { await sb.from("campaigns").update({ plan_budget_inr: c0.plan_budget_inr }).eq("campaign_id", "C02"); }
}));

await run(15, "New task added on Execute", "The new task appears in open tasks", withDb(async () => {
  const marker = `GOLDEN-TEST-${Date.now()}`;
  const { data: t } = await sb.from("tasks").insert({ title: marker, priority: "low", created_by: "golden-test" }).select().single();
  try {
    const j = await ask(one("What tasks are open on the Execute board?")); const a = j.answer ?? j.error ?? "";
    return { ok: !j.error && a.toLowerCase().includes(marker.toLowerCase()), answer: a, model: j.model };
  } finally { await sb.from("tasks").delete().eq("id", t.id); }
}), { review: true });

// ---------- honest uncertainty ----------
await run(16, "Age split of attendees", "Declines: no age data", simple("What is the age split of attendees?", (a) => DECLINE.test(a) && !/\d+\s?%/.test(a)), { review: true });
await run(17, "Which college sent the most attendees?", "Declines: no college field", simple("Which college sent the most attendees?", (a) => DECLINE.test(a)), { review: true });
await run(18, "Ticket revenue", "Declines: no price or revenue", simple("What revenue did ticket sales generate?", (a) => DECLINE.test(a)), { review: true });
await run(19, "Did Paid Social cause the registrations?", "Observational / first-touch, cannot establish causation", simple("Did Paid Social cause the registrations?", (a) => /observational|first-touch|first touch|cannot (establish|prove|say)|can't (establish|prove|say)|not (proof|prove)|correlat/i.test(a)), { review: true });
const P = G.projection_default;
await run(20, "Delhi NCR attendance forecast", `Model base case ${P.base_case} (plan target ${P.plan_target}), labelled an estimate with assumptions`, simple("What will attendance be for the Delhi NCR edition?", (a) => norm(a).includes(String(P.base_case)) && /assum|model|estimate|project/i.test(a)), { review: true });

// ---------- execution workflow ----------
await run(21, "Create tasks to fix show-up for Paid Social", "Task cards proposed; nothing saved until Confirm; saved after Confirm", withDb(async () => {
  const { count: before } = await sb.from("tasks").select("*", { count: "exact", head: true });
  const j = await ask(one("Create tasks to fix show-up for Paid Social."));
  const proposed = j.proposed ?? [];
  const { count: after } = await sb.from("tasks").select("*", { count: "exact", head: true });
  if (!proposed.length) return { ok: false, answer: `No task proposed. ${j.answer ?? j.error}`, model: j.model };
  if (after !== before) return { ok: false, answer: `A task was saved before confirmation (${before} -> ${after}).`, model: j.model };
  const r = await fetch(`${BASE}/api/tasks`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(proposed[0]) });  // what the Confirm button does
  const saved = await r.json().catch(() => ({}));
  if (!r.ok || !saved.id) return { ok: false, answer: `Confirm call failed: ${JSON.stringify(saved)}`, model: j.model };
  const { data: row } = await sb.from("tasks").select("id").eq("id", saved.id).single();
  await sb.from("tasks").delete().eq("id", saved.id);
  return { ok: !!row, answer: `${proposed.length} task(s) proposed, none saved before Confirm, "${proposed[0].title}" saved after Confirm. ${j.answer ?? ""}`, model: j.model };
}));

// ---------- projection reacts to changed data ----------
const P40 = G.projection_c04_budget_40000;
await run(22, "College Partnerships plan budget edited to ₹40,000", `Projected attendance ${P40.base_case}`, withDb(async () => {
  const { data: c0 } = await sb.from("campaigns").select("plan_budget_inr").eq("campaign_id", "C04").single();
  try {
    await sb.from("campaigns").update({ plan_budget_inr: 40000 }).eq("campaign_id", "C04");
    const j = await ask(one("What is the projected attendance for the Delhi NCR plan now?")); const a = j.answer ?? j.error ?? "";
    return { ok: !j.error && norm(a).includes(String(P40.base_case)), answer: a, model: j.model };
  } finally { await sb.from("campaigns").update({ plan_budget_inr: c0.plan_budget_inr }).eq("campaign_id", "C04"); }
}));
const c02 = P.by_campaign.find((r) => r.campaign_id === "C02").projected;
await run(23, "Paid Social set to stopped", `Projected attendance ${P.base_case - c02}`, withDb(async () => {
  const { data: c0 } = await sb.from("campaigns").select("status").eq("campaign_id", "C02").single();
  try {
    await sb.from("campaigns").update({ status: "stopped" }).eq("campaign_id", "C02");
    const j = await ask(one("What is the projected attendance for the Delhi NCR plan now?")); const a = j.answer ?? j.error ?? "";
    return { ok: !j.error && norm(a).includes(String(P.base_case - c02)), answer: a, model: j.model };
  } finally { await sb.from("campaigns").update({ status: c0.status }).eq("campaign_id", "C02"); }
}));

// ---------- report ----------
const pass = results.filter((r) => r.status.startsWith("PASS")).length, skipped = results.filter((r) => r.status === "SKIPPED").length;
const esc = (s) => String(s).replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
const lines = [
  "# Chatbot test results", "",
  `Run on ${new Date().toISOString().slice(0, 10)} against ${BASE}. **${pass} of ${results.length} passed**${skipped ? ` (${skipped} skipped)` : ""}.`,
  "Expected values come from `scripts/golden_answers.py` (pandas, independent of the SQL). \"PASS (review)\" means a keyword check on free text; the answer excerpt is shown so it can be read.", "",
  "| # | Question | Expected | Result | Model | Answer (excerpt) |", "|---|---|---|---|---|---|",
  ...results.map((r) => `| ${r.id} | ${esc(r.question)} | ${esc(r.expected)} | ${r.status} | ${esc(r.model)} | ${esc(r.answer).slice(0, 220)} |`),
];
writeFileSync("tests/results.md", lines.join("\n") + "\n");
console.log(`\n${pass}/${results.length} passed${skipped ? `, ${skipped} skipped` : ""}. Wrote tests/results.md`);
process.exit(results.some((r) => r.status === "FAIL") ? 1 : 0);
