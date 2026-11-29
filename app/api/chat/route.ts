import { NextResponse } from "next/server";
import { TOOL_DECLARATIONS, runTool, type Proposed } from "@/lib/tools";
import { DEFAULT_AS_OF, getFunnel, getSettings, inr, pct } from "@/lib/metrics";
import { decide } from "@/lib/decisions";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Only greetings and empty/one-word inputs are answered without the model (saves quota). Everything else,
// including off-topic questions, goes to the model, which is told to stay inside the campaign data.
function quickReply(question: string) {
  const t = question.trim().toLowerCase();
  if (/^(hi|hello|hey|good morning|good evening)[!. ]*$/.test(t))
    return "Hello. I can analyse registrations, attendance, spend, conversion stages, campaign verdicts and budget what-ifs, and propose tasks for the Execute board.";
  if (t.length < 3 || /^(what|why|how|when|where|who|help|test|okay|yes|no)\??$/.test(t))
    return "I need a little more detail. Name a campaign, a metric or a decision you want to explore.";
  return null;
}

const SYSTEM = `You are the Growth Analyst & Copilot inside the CampusFest attendee-growth command center (Delhi NCR edition).
You answer ONLY from the live database through your tools. Rules:
1. Never state a number you did not get from a tool result in this turn. Do your own arithmetic with the calculate tool or in SQL. For budget what-ifs and projections use simulate_budget_change (or get_metric for the current plan), never mental maths.
2. For performance questions call get_metric first. For anything else, call get_schema, then run_sql. Several tool calls are fine. After any change the user mentions, call the tools again; never reuse an earlier result.
3. Separate evidence (numbers from tools, with the as-of date) from inference and assumptions. Anything in the simulated plan layer (is_simulated=true, plan_budget_inr, plan_attendees, settings.saturation_factor, venue capacity, stretch target) is an assumption, not a fact. Actuals are CampusFest 2025 data.
4. If the data cannot answer the question, say so plainly in one sentence and name what is not tracked in everyday words (for example "the dashboard has no age, college or ticket-revenue data"). Do not guess or fill the gap with general knowledge. Then offer one related question the dashboard CAN answer. Do not mention table names, SQL, JSON or how a developer could add data.
5. Attribution is first-touch and observational: never claim a campaign caused attendance. Say gaps are leads to test.
6. To recommend work, call propose_task (one call per task, with campaign_id, owner if known, a due date and priority). Never say a task was created; the user must press Confirm on the card.
7. If the question is unrelated to campaigns, attendance, budgets or tasks, say it is outside what you can help with here and suggest a campaign question.
8. Format: a direct answer first, then "Evidence" (bullets with numbers and the as-of date), then "Assumptions and gaps" if any, then at most one suggested next step. Keep it under 220 words unless asked for more. Use ₹ and Indian digit grouping. Plain bullets and short headings only. Never show raw JSON, code, SQL or tool syntax.
9. Speak only to the website user.`;

type Msg = { role: "user" | "assistant"; text: string };

// Gemini rejects an OBJECT schema with empty properties, so tools without arguments omit `parameters`.
const FUNCTION_DECLARATIONS = TOOL_DECLARATIONS.map((tool: any) => {
  const hasParams = tool.parameters && Object.keys(tool.parameters.properties ?? {}).length > 0;
  return hasParams ? { name: tool.name, description: tool.description, parameters: tool.parameters } : { name: tool.name, description: tool.description };
});

async function callGemini(model: string, contents: any[], systemInstruction: string, signal: AbortSignal) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY ?? "" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents,
      tools: [{ functionDeclarations: FUNCTION_DECLARATIONS }],
      generationConfig: { temperature: 0.2 },
    }),
    signal,
  });
  if (!r.ok) {
    const body = await r.text();
    let message = body;
    try { message = JSON.parse(body).error?.message ?? body; } catch { /* keep raw body */ }
    throw Object.assign(new Error(message.slice(0, 500)), { status: r.status });
  }
  return r.json();
}

async function agent(model: string, history: Msg[], asOf: string, signal: AbortSignal) {
  const today = new Date().toISOString().slice(0, 10);
  const systemInstruction = `${SYSTEM}\n\nContext: today's date is ${today} (use it for task due dates). The user has selected ${asOf} as the "as of" date for the data; pass it to get_metric and state it in date-based answers.`;
  const contents: any[] = history.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.text }] }));
  const proposed: Proposed[] = [];
  const trace: { tool: string; args: any; summary: string }[] = [];
  for (let step = 0; step < 8; step++) {
    const data = await callGemini(model, contents, systemInstruction, signal);
    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const calls = parts.filter((part: any) => part.functionCall);
    if (!calls.length) {
      const text = parts.map((part: any) => part.text ?? "").join("").trim();
      return { answer: text || "I could not produce an answer from the data. Please rephrase the question.", trace, proposed, model };
    }
    contents.push({ role: "model", parts });   // keep the parts untouched so thought signatures are preserved
    const responses: any[] = [];
    for (const part of calls) {
      const call = part.functionCall;
      const args = call.args ?? {};
      const result = await runTool(call.name, args, proposed, asOf);
      const json = JSON.stringify(result);
      trace.push({ tool: call.name, args, summary: json.length > 260 ? json.slice(0, 260) + "…" : json });
      // Gemini requires functionResponse.response to be a JSON object.
      let payload: any = json.length > 14000 ? { truncated: true, note: "Result too large; narrow the query.", preview: json.slice(0, 14000) } : result;
      if (payload === null || typeof payload !== "object" || Array.isArray(payload)) payload = { result: payload };
      responses.push({ functionResponse: { name: call.name, response: payload } });
    }
    contents.push({ role: "user", parts: responses });
  }
  return { answer: "I ran out of analysis steps for this question. Try asking it more narrowly.", trace, proposed, model };
}

// Used when every configured model is rate-limited or unavailable. Rule engine only, and labelled as such.
async function degraded(asOf: string) {
  const [rows, s] = await Promise.all([getFunnel(asOf), getSettings()]);
  const lines = decide(rows, s).filter((x) => x.action !== "watch")
    .map((x) => `- ${x.name}: ${x.action === "stop" ? "pause / cut" : x.action === "change" ? "improve" : "scale"} (${inr(x.cpa)} per attendee, show-up ${pct(x.showup)})`);
  return {
    answer: `Direct answer:\nThe AI analyst is busy right now (usage limit reached), so I cannot answer your question in detail. Here is the rule-based diagnosis from the live data as of ${asOf} instead.\n\nEvidence:\n${lines.join("\n")}\n\nSuggested next step:\nAsk again in a minute for a full answer.`,
    trace: [], proposed: [], model: "rule-engine",
  };
}

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid request body." }, { status: 400 }); }
  const messages: Msg[] = (Array.isArray(body?.messages) ? body.messages : [])
    .filter((m: any) => (m?.role === "user" || m?.role === "assistant") && typeof m?.text === "string" && m.text.trim())
    .map((m: any) => ({ role: m.role, text: String(m.text).slice(0, 4000) }));
  while (messages.length && messages[0].role !== "user") messages.shift();     // history must start with a user turn
  if (!messages.length || messages[messages.length - 1].role !== "user") return NextResponse.json({ error: "Send a question to get started." }, { status: 400 });
  const asOf = /^2025-\d{2}-\d{2}$/.test(body?.as_of ?? "") ? body.as_of : DEFAULT_AS_OF;

  const quick = quickReply(messages[messages.length - 1].text);
  if (quick) return NextResponse.json({ answer: `Direct answer:\n${quick}`, trace: [], proposed: [], model: "scope-guard" });

  if (!process.env.GEMINI_API_KEY) return NextResponse.json({ error: "The AI analyst is not configured (GEMINI_API_KEY is missing on the server)." }, { status: 500 });
  const models = (process.env.GEMINI_MODELS ?? "gemini-2.5-flash").split(",").map((m) => m.trim()).filter(Boolean);
  let lastErr: any;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 50_000);
  try {
    for (const m of models) {
      try {
        return NextResponse.json(await agent(m, messages.slice(-12), asOf, controller.signal));
      } catch (e: any) {
        lastErr = controller.signal.aborted ? Object.assign(new Error("The AI request timed out."), { status: 504 }) : e;
        console.error(`[chat] model ${m} failed:`, lastErr?.status, lastErr?.message);
        if (![404, 429, 500, 503].includes(lastErr?.status)) break;   // not a quota/availability problem: don't hide it
      }
    }
  } finally {
    clearTimeout(timeout);
  }
  if ([429, 503].includes(lastErr?.status)) return NextResponse.json(await degraded(asOf));
  return NextResponse.json({ error: lastErr?.status === 504 ? "The AI request timed out. Please try again." : "The AI analyst could not complete this request. Please try again." }, { status: lastErr?.status === 504 ? 504 : 502 });
}
