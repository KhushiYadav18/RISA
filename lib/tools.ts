import { sb } from "./supabase";
import { DEFAULT_AS_OF, getFunnel, getKpis, getSettings, getTasks } from "./metrics";
import { project } from "./projection";
import { decide } from "./decisions";
import { DEFINITIONS, KNOWN_GAPS } from "./definitions";

const TABLES = ["campaigns", "targets", "daily_marketing", "people", "engagements", "registrations",
  "registration_history", "checkins", "tasks", "settings"];

// Tool declarations sent to the Gemini API as functionDeclarations (see app/api/chat/route.ts).
// A tool with no arguments simply has no `parameters` (Gemini rejects an empty OBJECT schema).
export const TOOL_DECLARATIONS = [
  { name: "get_schema", description: "Live list of tables, columns, row counts, SQL functions, metric definitions and fields the data does NOT contain. Call before writing SQL or before saying data is missing." },
  { name: "get_metric", description: "Funnel KPIs per campaign and overall as of a date (YYYY-MM-DD, IST end of day; default 2025-04-20): spend, impressions, clicks, sessions, registration starts, identified, registered, confirmed, attended, cost per attendee, show-up, scale/change/stop verdict per campaign, current thresholds, plus the Delhi NCR attendance projection model (base case, plan target, stretch gap, capacity, budget). Use first for performance, diagnosis, budget and forecast questions. Call it again after any change; never reuse an earlier result.", parameters: { type: "object", properties: { as_of: { type: "string", description: "YYYY-MM-DD" }, campaign_id: { type: "string", description: "Optional, e.g. C02" } } } },
  { name: "run_sql", description: "Run ONE read-only SELECT/WITH query on the live tables or on funnel_as_of(timestamptz), kpis_as_of(timestamptz), weekly_trend(). Max 200 rows. Use for questions get_metric cannot answer. Note: raw tables are not deduplicated by status/type; apply the definitions.", parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } },
  { name: "calculate", description: "Evaluate an arithmetic expression (numbers, + - * / parentheses). Use for ALL arithmetic you do yourself.", parameters: { type: "object", properties: { expression: { type: "string" } }, required: ["expression"] } },
  { name: "list_tasks", description: "Current tasks from the management tool (title, owner, due date, status, campaign)." },
  { name: "simulate_budget_change", description: "What-if on the Delhi NCR plan WITHOUT saving anything. Give plan-budget and/or status overrides for one or more campaigns (and optionally a different saturation_factor) and get the projection before vs after, using the exact same model as the Overview page. Use for 'what if we move/cut/add budget', 'what if we pause X' and stretch-target questions. Never do this arithmetic yourself.", parameters: { type: "object", properties: { changes: { type: "array", description: "Overrides to apply to the saved plan", items: { type: "object", properties: { campaign_id: { type: "string", description: "e.g. C04" }, plan_budget_inr: { type: "number", description: "New plan budget in INR for this campaign" }, status: { type: "string", enum: ["active", "planned", "paused", "stopped"] } }, required: ["campaign_id"] } }, saturation_factor: { type: "number", description: "Optional override of the saturation factor" } }, required: ["changes"] } },
  { name: "propose_task", description: "Propose a task for the Execute board. Nothing is saved until the user clicks Confirm; never tell the user it was created.", parameters: { type: "object", properties: { title: { type: "string" }, description: { type: "string" }, campaign_id: { type: "string" }, owner: { type: "string" }, due_date: { type: "string", description: "YYYY-MM-DD" }, priority: { type: "string", enum: ["low", "medium", "high"] } }, required: ["title"] } },
];

export type Proposed = { title: string; description?: string; campaign_id?: string; owner?: string; due_date?: string; priority?: string };

export async function runTool(name: string, args: any, proposed: Proposed[], defaultAsOf = "2025-04-20"): Promise<any> {
  try {
    switch (name) {
      case "get_schema": {
        const client = sb();
        const { data: cols } = await client.rpc("list_columns");
        const counts: Record<string, number> = {};
        for (const t of TABLES) {
          const { count } = await client.from(t).select("*", { count: "exact", head: true });
          counts[t] = count ?? 0;
        }
        const byTable: Record<string, string[]> = {};
        for (const c of (cols as any[]) ?? []) (byTable[c.table_name] ??= []).push(`${c.column_name}:${c.data_type}`);
        return { tables: byTable, row_counts: counts, functions: ["funnel_as_of(p_as_of timestamptz)", "kpis_as_of(p_as_of timestamptz)", "weekly_trend()"], definitions: DEFINITIONS, data_not_available: KNOWN_GAPS, data_period: "CampusFest 2025 actuals cover 2025-01-15 to 2025-04-20; event on 12-13 Apr 2025." };
      }
      case "get_metric": {
        const asOf = /^\d{4}-\d{2}-\d{2}$/.test(String(args?.as_of ?? "")) ? String(args.as_of) : defaultAsOf;
        const fullSeason = asOf === DEFAULT_AS_OF;
        const [rows, kpis, settings, finalRows, finalKpis] = await Promise.all([
          getFunnel(asOf), getKpis(asOf), getSettings(),
          fullSeason ? Promise.resolve(null) : getFunnel(), fullSeason ? Promise.resolve(null) : getKpis(),
        ]);
        const verdicts = decide(rows, settings);
        const pick = args?.campaign_id ? (x: any) => x.campaign_id === args.campaign_id : () => true;
        const r0 = (v: number | null, d = 0) => (v === null ? null : +v.toFixed(d));
        const proj = project(finalRows ?? rows, settings, (finalKpis ?? kpis).unique_visitors);
        return {
          as_of: asOf, overall: kpis,
          thresholds_and_assumptions: settings,
          campaigns: rows.filter(pick).map((r) => {
            const v = verdicts.find((x) => x.campaign_id === r.campaign_id);
            return {
              campaign_id: r.campaign_id, name: r.name, status: r.status, simulated: r.is_simulated,
              spend_inr: r.spend_inr, impressions: r.impressions, clicks: r.clicks, sessions: r.sessions, reg_starts: r.reg_starts,
              identified: r.identified, registered: r.registered, confirmed: r.confirmed, attended: r.attended,
              cost_per_attendee: r0(r.cpa), showup: r0(r.showup, 3), id_to_reg: r0(r.id_to_reg, 3), reg_to_conf: r0(r.reg_to_conf, 3),
              plan_budget_inr: r.plan_budget_inr, plan_attendees: r.plan_attendees,
              verdict: v?.action, biggest_leak: v?.bottleneck,
            };
          }),
          projection: {
            note: "Model, not data. Always uses the full 2025 season as baseline, whatever as-of date is selected.",
            base_case_attendees: proj.base_case, plan_target_attendees: proj.plan_target, baseline_2025_visitors: proj.baseline_2025,
            walk_ins: proj.walk_ins, stretch_target: proj.stretch_target, gap_to_stretch: proj.gap_to_stretch,
            venue_capacity: proj.venue_capacity, over_capacity: proj.over_capacity,
            plan_budget_total: proj.plan_budget_total, total_budget: proj.total_budget, budget_headroom: proj.budget_headroom,
            extra_spend_to_reach_stretch_lower_bound: proj.stretch_extra_spend_lower_bound,
            by_campaign: proj.rows.filter((r) => pick(r)).map((r) => ({
              campaign_id: r.campaign_id, name: r.name, plan_budget_inr: r.plan_budget_inr, projected_attendees: r.projected,
              avg_cost: r0(r.avg_cost), marginal_cost: r0(r.marginal_cost), method: r.method,
            })),
            assumptions: proj.assumptions,
          },
        };
      }
      case "run_sql": {
        const { data, error } = await sb().rpc("exec_readonly", { q: String(args?.query ?? "") });
        if (error) return { error: error.message };
        return { row_count: (data as any[]).length, rows: data };
      }
      case "calculate": {
        const e = String(args?.expression ?? "");
        if (!/^[0-9+\-*/().\s]+$/.test(e)) return { error: "Only numbers and + - * / ( ) are allowed" };
        const v = Function(`"use strict"; return (${e});`)();
        if (typeof v !== "number" || !Number.isFinite(v)) return { error: "Expression did not produce a finite number" };
        return { result: v };
      }
      case "list_tasks": {
        const tasks = await getTasks();   // wrapped in an object: the Gemini API only accepts object tool results
        return { count: tasks.length, tasks: tasks.map((t) => ({ title: t.title, status: t.status, owner: t.owner, due_date: t.due_date, priority: t.priority, campaign_id: t.campaign_id, created_by: t.created_by })) };
      }
      case "simulate_budget_change": {
        const [rows, kpis, settings] = await Promise.all([getFunnel(), getKpis(), getSettings()]);
        const changes: any[] = Array.isArray(args?.changes) ? args.changes : [];
        const unknown = changes.filter((c) => !rows.some((r) => r.campaign_id === c?.campaign_id)).map((c) => String(c?.campaign_id));
        if (!changes.length) return { error: "Provide at least one change" };
        if (unknown.length) return { error: `Unknown campaign_id: ${unknown.join(", ")}. Valid ids: ${rows.map((r) => r.campaign_id).join(", ")}` };
        const sat = Number(args?.saturation_factor);
        const s2 = Number.isFinite(sat) && sat > 0 ? { ...settings, saturation_factor: sat } : settings;
        const edited = rows.map((r) => {
          const c = changes.find((x) => x.campaign_id === r.campaign_id);
          if (!c) return r;
          const b = Number(c.plan_budget_inr);
          return {
            ...r,
            plan_budget_inr: c.plan_budget_inr !== undefined && Number.isFinite(b) && b >= 0 ? b : r.plan_budget_inr,
            status: ["active", "planned", "paused", "stopped"].includes(c.status) ? c.status : r.status,
          };
        });
        const before = project(rows, settings, kpis.unique_visitors), after = project(edited, s2, kpis.unique_visitors);
        const brief = (p: ReturnType<typeof project>) => ({ base_case_attendees: p.base_case, plan_budget_total: p.plan_budget_total, budget_headroom: p.budget_headroom, gap_to_stretch: p.gap_to_stretch, over_capacity: p.over_capacity });
        return {
          saved: false, note: "Simulation only. Nothing was changed in the database. Model output, not data; it depends on the saturation assumption.",
          saturation_factor_used: s2.saturation_factor, before: brief(before), after: brief(after),
          change_in_base_case: after.base_case - before.base_case,
          by_campaign: after.rows.map((r) => ({ campaign_id: r.campaign_id, name: r.name, plan_budget_inr: r.plan_budget_inr, projected_before: before.rows.find((b) => b.campaign_id === r.campaign_id)?.projected, projected_after: r.projected, method: r.method })),
        };
      }
      case "propose_task": {
        const title = String(args?.title ?? "").trim();
        if (!title) return { error: "title is required" };
        const prio = ["low", "medium", "high"].includes(args?.priority) ? args.priority : undefined;
        const due = /^\d{4}-\d{2}-\d{2}$/.test(String(args?.due_date ?? "")) ? args.due_date : undefined;
        const camp = /^C\d{2,}$/.test(String(args?.campaign_id ?? "")) ? args.campaign_id : undefined;
        proposed.push({ title: title.slice(0, 200), description: args?.description ? String(args.description) : undefined, campaign_id: camp, owner: args?.owner ? String(args.owner) : undefined, due_date: due, priority: prio });
        return { status: "pending_user_confirmation", note: "Shown to the user as a card. Not saved until they confirm." };
      }
      default:
        return { error: `Unknown tool ${name}` };
    }
  } catch (e: any) {
    return { error: String(e?.message ?? e) };
  }
}
