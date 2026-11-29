"use server";
import { revalidatePath } from "next/cache";
import { sb } from "@/lib/supabase";

const refresh = () => revalidatePath("/", "layout");
const str = (v: FormDataEntryValue | null) => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: FormDataEntryValue | null) => { if (typeof v !== "string" || !v.trim()) return null; const x = Number(v); return Number.isFinite(x) ? x : null; };
const isDate = (v: string | null) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
// A failed write must be visible (app/error.tsx shows it), never silently ignored.
const ok = (error: { message: string } | null, what: string) => { if (error) throw new Error(`${what} failed: ${error.message}`); };

// ---------- tasks ----------
export async function createTask(fd: FormData) {
  const title = str(fd.get("title")); if (!title) return;
  const due = str(fd.get("due_date"));
  const { error } = await sb().from("tasks").insert({
    title: title.slice(0, 200), description: str(fd.get("description")), campaign_id: str(fd.get("campaign_id")),
    owner: str(fd.get("owner")), due_date: isDate(due) ? due : null,
    priority: ["low", "medium", "high"].includes(str(fd.get("priority")) ?? "") ? str(fd.get("priority")) : "medium",
  });
  ok(error, "Creating the task"); refresh();
}
export async function updateTask(fd: FormData) {
  const id = str(fd.get("id")), title = str(fd.get("title")); if (!id || !title) return;
  const due = str(fd.get("due_date"));
  const { error } = await sb().from("tasks").update({
    title: title.slice(0, 200), owner: str(fd.get("owner")), due_date: isDate(due) ? due : null,
    campaign_id: str(fd.get("campaign_id")),
    priority: ["low", "medium", "high"].includes(str(fd.get("priority")) ?? "") ? str(fd.get("priority")) : "medium",
  }).eq("id", id);
  ok(error, "Updating the task"); refresh();
}
export async function setTaskStatus(fd: FormData) {
  const id = str(fd.get("id")), status = str(fd.get("status"));
  if (!id || !status || !["todo", "doing", "done"].includes(status)) return;
  const { error } = await sb().from("tasks").update({ status }).eq("id", id);
  ok(error, "Updating the task status"); refresh();
}
export async function deleteTask(fd: FormData) {
  const id = str(fd.get("id")); if (!id) return;
  const { error } = await sb().from("tasks").delete().eq("id", id);
  ok(error, "Deleting the task"); refresh();
}
export async function taskFromVerdict(fd: FormData) {
  const title = str(fd.get("title")); if (!title) return;
  const c = sb();
  // Don't pile up duplicates if the button is pressed twice.
  const { data: existing } = await c.from("tasks").select("id").eq("title", title).neq("status", "done").limit(1);
  if (existing?.length) { refresh(); return; }
  const { error } = await c.from("tasks").insert({
    title, description: str(fd.get("description")), campaign_id: str(fd.get("campaign_id")),
    priority: str(fd.get("priority")) ?? "medium", created_by: "rules",
    due_date: new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10),
  });
  ok(error, "Creating the task"); refresh();
}

// ---------- campaigns ----------
export async function updateCampaign(fd: FormData) {
  const id = str(fd.get("campaign_id")); if (!id) return;
  const patch: Record<string, any> = {};
  const b = num(fd.get("plan_budget_inr")), a = num(fd.get("plan_attendees")), st = str(fd.get("status")), owner = str(fd.get("owner_name"));
  if (b !== null && b >= 0) patch.plan_budget_inr = b;
  if (a !== null && a >= 0) patch.plan_attendees = Math.round(a);
  if (st && ["active", "planned", "paused", "stopped"].includes(st)) patch.status = st;
  if (owner) patch.owner_name = owner;
  if (Object.keys(patch).length) { const { error } = await sb().from("campaigns").update(patch).eq("campaign_id", id); ok(error, "Saving the campaign"); }
  refresh();
}
export async function createCampaign(fd: FormData) {
  const name = str(fd.get("name")); if (!name) return;
  const c = sb();
  const { data } = await c.from("campaigns").select("campaign_id");
  const next = Math.max(0, ...(data ?? []).map((r: any) => parseInt(String(r.campaign_id).replace(/\D/g, ""), 10) || 0)) + 1;
  const { error } = await c.from("campaigns").insert({
    campaign_id: `C${String(next).padStart(2, "0")}`, name: name.slice(0, 80), channel: str(fd.get("channel")),
    owner_name: str(fd.get("owner_name")), target_audience: str(fd.get("target_audience")),
    status: "planned", is_simulated: true,                      // no actuals yet, so it is a plan assumption
    plan_budget_inr: Math.max(0, num(fd.get("plan_budget_inr")) ?? 0), plan_attendees: Math.max(0, Math.round(num(fd.get("plan_attendees")) ?? 0)),
  });
  ok(error, "Creating the campaign"); refresh();
}
// Adds one day of campaign activity / spend. Funnel, cost per attendee, budget left and the weekly trend all recompute from it.
export async function logActivity(fd: FormData) {
  const cid = str(fd.get("campaign_id")), date = str(fd.get("activity_date"));
  if (!cid || !isDate(date) || date! < "2025-01-15" || date! > "2025-04-20") return;
  const n = (k: string) => Math.max(0, Math.round(num(fd.get(k)) ?? 0));
  const { error } = await sb().from("daily_marketing").insert({
    activity_id: `UI-${cid}-${Date.now()}`, campaign_id: cid, activity_date: date,
    impressions: n("impressions"), clicks: n("clicks"), reached: 0, sessions: n("sessions"), reg_starts: n("reg_starts"),
    spend_inr: Math.max(0, num(fd.get("spend_inr")) ?? 0), platform: "logged in command center",
  });
  ok(error, "Logging the activity"); refresh();
}

// ---------- thresholds and assumptions ----------
const LIMITS: Record<string, [number, number]> = {
  cpa_scale: [0, 100000], cpa_stop: [0, 100000], showup_good: [0, 1], showup_min: [0, 1],
  saturation_factor: [0.1, 10], total_budget_inr: [0, 1e9], plan_walkins: [0, 1e6], stretch_attendees: [0, 1e6], venue_capacity: [0, 1e6],
};
export async function updateSettings(fd: FormData) {
  const patch: Record<string, number> = {};
  for (const [k, [lo, hi]] of Object.entries(LIMITS)) { const v = num(fd.get(k)); if (v !== null && v >= lo && v <= hi) patch[k] = v; }
  if (Object.keys(patch).length) { const { error } = await sb().from("settings").update(patch).eq("id", 1); ok(error, "Saving the settings"); }
  refresh();
}
