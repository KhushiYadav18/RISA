"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Proposed = { title: string; description?: string; campaign_id?: string; owner?: string; due_date?: string; priority?: string };
type Turn = { role: "user" | "assistant"; text: string; trace?: { tool: string; args: any; summary: string }[]; proposed?: (Proposed & { state?: "saving" | "saved" | "dismissed" | "error" })[]; model?: string };

// Renders the model's answer as-is: headings, bullets, numbered lists, simple tables and **bold**.
// Nothing is filtered out, so caveats, assumptions and "data not available" statements always reach the user.
const SECTION = /^(direct answer|answer|evidence(?: \(.*?\))?|assumptions(?: and gaps| & gaps)?|suggested next step|next step)$/i;

function inline(value: string, key: string) {
  return value.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={`${key}-${i}`}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) return <code key={`${key}-${i}`}>{part.slice(1, -1)}</code>;
    return <span key={`${key}-${i}`}>{part}</span>;
  });
}

type Block =
  | { type: "section"; title: string; text?: string }
  | { type: "paragraph"; text: string }
  | { type: "bullets"; items: string[]; ordered?: boolean }
  | { type: "table"; rows: string[][] };

function parse(text: string): Block[] {
  const blocks: Block[] = [];
  let list: { items: string[]; ordered: boolean } | null = null;
  let table: string[][] | null = null;
  const flush = () => {
    if (list) blocks.push({ type: "bullets", items: list.items, ordered: list.ordered });
    if (table) blocks.push({ type: "table", rows: table });
    list = null; table = null;
  };
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    if (line.startsWith("```")) continue;                       // never show code fences
    if (line.startsWith("|")) {
      if (list) flush();
      const cells = line.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue; // table separator row
      (table ??= []).push(cells);
      continue;
    }
    if (table) flush();
    const heading = line.match(/^#{1,4}\s+(.+)$/);
    const bold = line.match(/^\*\*([^*]+?)\*\*:?\s*(\([^)]*\))?\s*$/);
    const labelled = line.match(/^(?:\*\*)?([A-Za-z][A-Za-z &()]{2,40}?)(?:\*\*)?:(?:\*\*)?\s*(.*)$/);
    const title = heading?.[1] ?? (bold ? `${bold[1]}${bold[2] ? " " + bold[2] : ""}` : undefined);
    if (title) { flush(); blocks.push({ type: "section", title: title.replace(/[*_]/g, "").replace(/:$/, "").trim().replace(/^direct answer$/i, "Answer") }); continue; }
    if (labelled && SECTION.test(labelled[1].trim())) {
      flush(); blocks.push({ type: "section", title: labelled[1].trim().replace(/^direct answer$/i, "Answer"), text: labelled[2] || undefined }); continue;
    }
    const bullet = line.match(/^[-*•]\s+(.*)$/), numbered = line.match(/^\d+[.)]\s+(.*)$/);
    if (bullet || numbered) {
      const ordered = !!numbered;
      if (list && list.ordered !== ordered) flush();
      (list ??= { items: [], ordered }).items.push((bullet ?? numbered)![1]);
      continue;
    }
    flush(); blocks.push({ type: "paragraph", text: line });
  }
  flush();
  return blocks;
}

function Answer({ text }: { text: string }) {
  const blocks = parse(text);
  return (
    <div className="copilot-answer">
      {blocks.map((block, i) => {
        if (block.type === "section")
          return (
            <section className="copilot-answer-section" key={i}>
              <div className="copilot-answer-label">{block.title}</div>
              {block.text && <div className="copilot-answer-direct">{inline(block.text, `s${i}`)}</div>}
            </section>
          );
        if (block.type === "bullets")
          return (
            <ul className="copilot-answer-list" key={i}>
              {block.items.map((item, j) => <li key={j}>{inline(item, `l${i}-${j}`)}</li>)}
            </ul>
          );
        if (block.type === "table")
          return (
            <div className="copilot-answer-table" key={i}>
              <table>
                <thead><tr>{block.rows[0].map((c, j) => <th key={j}>{inline(c, `h${i}-${j}`)}</th>)}</tr></thead>
                <tbody>{block.rows.slice(1).map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{inline(c, `c${i}-${j}-${k}`)}</td>)}</tr>)}</tbody>
              </table>
            </div>
          );
        return <p className="copilot-answer-paragraph" key={i}>{inline(block.text, `p${i}`)}</p>;
      })}
    </div>
  );
}

const PROMPTS = [
  "Why are we behind the registration goal?",
  "Which channel should we cut first, and what should we do with the money?",
  "What if we move ₹30,000 from Creator Partners to College Partnerships?",
  "What is the age split of our attendees?",
];

export default function Copilot() {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const [asOf, setAsOf] = useState("2025-04-20");

  useEffect(() => {
    const selected = new URLSearchParams(window.location.search).get("asof");
    setAsOf(selected && /^2025-\d{2}-\d{2}$/.test(selected) ? selected : "2025-04-20");
  }, []);
  const endRef = useRef<HTMLDivElement>(null);

  async function send(text: string) {
    const q = text.trim(); if (!q || busy) return;
    const next: Turn[] = [...turns, { role: "user", text: q }];
    setTurns(next); setInput(""); setBusy(true);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 50_000);
    try {
      const r = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ as_of: asOf, messages: next.map((t) => ({ role: t.role, text: t.text })) }), signal: controller.signal });
      const j = await r.json().catch(() => ({} as any));
      setTurns([...next, { role: "assistant", text: j.answer ?? j.error ?? `The server returned an unexpected response (HTTP ${r.status}). Please try again.`, trace: j.trace, proposed: j.proposed, model: j.model }]);
    } catch {
      const text = controller.signal.aborted
        ? "This request took too long. Please try again."
        : "Could not reach the server. Check your connection and try again.";
      setTurns([...next, { role: "assistant", text }]);
    } finally {
      window.clearTimeout(timeout);
      setBusy(false);
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
    }
  }

  const patchProposed = (ti: number, pi: number, state: "saving" | "saved" | "dismissed" | "error") =>
    setTurns((cur) => cur.map((t, i) => i !== ti ? t : { ...t, proposed: t.proposed!.map((x, j) => j !== pi ? x : { ...x, state }) }));

  async function confirm(ti: number, pi: number) {
    const p = turns[ti].proposed![pi];
    if (p.state === "saving" || p.state === "saved") return;      // no double-adds
    patchProposed(ti, pi, "saving");
    try {
      const r = await fetch("/api/tasks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) });
      patchProposed(ti, pi, r.ok ? "saved" : "error");
      if (r.ok) router.refresh();
    } catch { patchProposed(ti, pi, "error"); }
  }
  const dismiss = (ti: number, pi: number) => patchProposed(ti, pi, "dismissed");

  return (
    <>
      <button onClick={() => setOpen(!open)} className="copilot-launch fixed bottom-4 right-4 z-30 rounded-full bg-marigold text-ink font-semibold px-4 py-3 shadow-lg" aria-expanded={open}>
        {open ? "Close assistant" : "Ask the growth assistant"}
      </button>
      {open && (
        <aside className="copilot-panel fixed bottom-20 right-4 z-30 w-[min(26rem,calc(100vw-2rem))] h-[min(36rem,calc(100vh-8rem))] card shadow-xl flex flex-col" aria-label="Growth assistant">
          <div className="copilot-header px-4 py-3 border-b border-line">
            <div className="flex items-center justify-between gap-2">
              <div className="font-display font-semibold">Growth assistant</div>
              {turns.length > 0 && <button className="text-xs underline opacity-80" onClick={() => setTurns([])}>New chat</button>}
            </div>
            <div className="text-xs text-muted">As of {asOf}</div>
          </div>
          <div className="copilot-thread flex-1 overflow-y-auto p-3 space-y-3 text-sm">
            {turns.length === 0 && (
              <div className="copilot-empty">
                <p>Ask about campaign performance, funnel bottlenecks, budgets, or the next action to take.</p>
                <div className="copilot-suggestions">
                  {PROMPTS.map((p) => <button key={p} onClick={() => send(p)}>{p}</button>)}
                </div>
              </div>
            )}
            {turns.map((t, ti) => (
              <div key={ti} className={`copilot-turn ${t.role === "user" ? "copilot-turn-user" : "copilot-turn-assistant"}`}>
                {t.role === "user" ? (
                  <div className="copilot-user-bubble">{t.text}</div>
                ) : (
                  <div className="copilot-assistant-bubble"><Answer text={t.text} /></div>
                )}
                {t.trace && t.trace.length > 0 && (
                  <details className="mt-1 text-xs text-muted"><summary className="cursor-pointer">How this was computed ({t.trace.length} data calls{t.model ? `, ${t.model}` : ""})</summary>
                    {t.trace.map((x, i) => <div key={i} className="mt-1 break-words"><span className="font-medium">{x.tool}</span> {JSON.stringify(x.args)}<div className="opacity-70">{x.summary}</div></div>)}
                  </details>
                )}
                {t.proposed?.map((p, pi) => (
                  <div key={pi} className="mt-2 rounded border border-marigold bg-white p-3 text-left">
                    <div className="text-xs text-muted">Proposed task</div>
                    <div className="font-medium">{p.title}</div>
                    <div className="text-xs text-muted">{[p.campaign_id, p.owner, p.due_date && `due ${p.due_date}`, p.priority].filter(Boolean).join(" · ")}</div>
                    {!p.state || p.state === "error" ? (
                      <div className="flex gap-2 mt-2"><button className="btn-solid" onClick={() => confirm(ti, pi)}>Confirm and add</button><button className="btn" onClick={() => dismiss(ti, pi)}>Dismiss</button>{p.state === "error" && <span className="text-xs text-stop self-center">Could not save. Try again.</span>}</div>
                    ) : <div className="text-xs mt-2">{p.state === "saving" ? "Saving…" : p.state === "saved" ? "Added to the Execute board." : "Dismissed."}</div>}
                  </div>
                ))}
              </div>
            ))}
            {busy && (
              <div className="copilot-loading" role="status">
                <span className="copilot-loading-dots"><i /><i /><i /></span>
                Analysing live campaign data
              </div>
            )}
            <div ref={endRef} />
          </div>
          <form onSubmit={(e) => { e.preventDefault(); send(input); }} className="p-3 border-t border-line flex gap-2">
            <input value={input} onChange={(e) => setInput(e.target.value)} className="input" placeholder="Ask about campaigns, funnel, budget…" aria-label="Message" />
            <button className="btn-solid" type="submit" disabled={busy}>Send</button>
          </form>
        </aside>
      )}
    </>
  );
}
