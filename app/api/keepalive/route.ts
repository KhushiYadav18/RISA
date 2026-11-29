import { NextResponse } from "next/server";
import { sb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

// Daily Vercel cron (see vercel.json). Real queries count as activity for Supabase's free-plan pause rule.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`)
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const c = sb();
  const [a, b] = await Promise.all([
    c.from("campaigns").select("*", { count: "exact", head: true }),
    c.rpc("kpis_as_of", { p_as_of: "2025-04-20T23:59:59+05:30" }),
  ]);
  return NextResponse.json({ ok: !a.error && !b.error, campaigns: a.count, at: new Date().toISOString() });
}
