import { NextResponse } from "next/server";
import { sb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

// Called when the user confirms a task proposed by the Growth Assistant.
export async function POST(req: Request) {
  const b = await req.json();
  if (!b?.title) return NextResponse.json({ error: "title required" }, { status: 400 });
  const { data, error } = await sb().from("tasks").insert({
    title: String(b.title).slice(0, 200), description: b.description ?? null, campaign_id: b.campaign_id ?? null,
    owner: b.owner ?? null, due_date: /^\d{4}-\d{2}-\d{2}$/.test(b.due_date ?? "") ? b.due_date : null,
    priority: ["low", "medium", "high"].includes(b.priority) ? b.priority : "medium", created_by: "assistant",
  }).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}
