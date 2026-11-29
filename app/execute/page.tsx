import { createTask, deleteTask, setTaskStatus, updateTask } from "@/app/actions";
import { getFunnel, getTasks } from "@/lib/metrics";

export const dynamic = "force-dynamic";

const COLS: { key: string; label: string }[] = [{ key: "todo", label: "To do" }, { key: "doing", label: "In progress" }, { key: "done", label: "Done" }];
const MOVE: Record<string, [string, string][]> = {
  todo: [["doing", "Start"]], doing: [["todo", "Back"], ["done", "Done"]], done: [["doing", "Reopen"]],
};

export default async function Execute() {
  const [tasks, camps] = await Promise.all([getTasks(), getFunnel()]);
  const nameOf = (id: string | null) => camps.find((c) => c.campaign_id === id)?.name ?? "General";
  const today = new Date().toISOString().slice(0, 10);
  const open = tasks.filter((t) => t.status !== "done");
  return (
    <div className="page-stack space-y-5">
      <div className="page-header">
        <h1 className="text-2xl font-semibold">Execute</h1>
        <p className="text-sm text-muted max-w-2xl">{open.length} open tasks, {open.filter((t) => t.due_date && t.due_date < today).length} overdue. Tasks come from you, the Decisions page, or the Growth Assistant (after you confirm).</p>
      </div>

      <form action={createTask} className="card p-4 grid grid-cols-2 md:grid-cols-6 gap-2 items-end">
        <label className="text-xs text-muted md:col-span-2">Task<input name="title" required className="input" placeholder="What needs doing?" /></label>
        <label className="text-xs text-muted">Campaign<select name="campaign_id" className="input"><option value="">General</option>{camps.map((c) => <option key={c.campaign_id} value={c.campaign_id}>{c.name}</option>)}</select></label>
        <label className="text-xs text-muted">Owner<input name="owner" className="input" /></label>
        <label className="text-xs text-muted">Due<input name="due_date" type="date" className="input" /></label>
        <label className="text-xs text-muted">Priority<select name="priority" defaultValue="medium" className="input"><option>low</option><option>medium</option><option>high</option></select></label>
        <button className="btn-solid md:col-start-6" type="submit">Add task</button>
      </form>

      <div className="grid md:grid-cols-3 gap-4">
        {COLS.map((col) => (
          <section key={col.key} className="space-y-2">
            <h2 className="font-semibold text-sm">{col.label} ({tasks.filter((t) => t.status === col.key).length})</h2>
            {tasks.filter((t) => t.status === col.key).map((t) => (
              <article key={t.id} className="card p-3 text-sm">
                <div className="font-medium">{t.title}</div>
                <div className="text-xs text-muted mt-1">{nameOf(t.campaign_id)} · {t.owner ?? "Unassigned"} · {t.priority}</div>
                {t.due_date && <div className={`text-xs mt-1 ${t.due_date < today && t.status !== "done" ? "text-stop font-semibold" : "text-muted"}`}>Due {t.due_date}{t.due_date < today && t.status !== "done" ? " (overdue)" : ""}</div>}
                {t.description && <div className="text-xs text-muted mt-1">{t.description}</div>}
                <div className="text-xs text-muted mt-1">Added by {t.created_by}</div>
                <div className="flex gap-2 mt-2">
                  {MOVE[col.key].map(([status, label]) => (
                    <form key={status} action={setTaskStatus}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="status" value={status} /><button className="btn" type="submit">{label}</button></form>
                  ))}
                  <form action={deleteTask}><input type="hidden" name="id" value={t.id} /><button className="btn" type="submit">Delete</button></form>
                </div>
                <details className="mt-2">
                  <summary className="text-xs text-muted cursor-pointer">Edit owner, deadline, priority</summary>
                  <form action={updateTask} className="mt-2 grid grid-cols-2 gap-2 items-end">
                    <input type="hidden" name="id" value={t.id} />
                    <label className="text-xs text-muted col-span-2">Task<input name="title" required defaultValue={t.title} className="input" /></label>
                    <label className="text-xs text-muted">Owner<input name="owner" defaultValue={t.owner ?? ""} className="input" /></label>
                    <label className="text-xs text-muted">Due<input name="due_date" type="date" defaultValue={t.due_date ?? ""} className="input" /></label>
                    <label className="text-xs text-muted">Campaign<select name="campaign_id" defaultValue={t.campaign_id ?? ""} className="input"><option value="">General</option>{camps.map((c) => <option key={c.campaign_id} value={c.campaign_id}>{c.name}</option>)}</select></label>
                    <label className="text-xs text-muted">Priority<select name="priority" defaultValue={t.priority} className="input"><option>low</option><option>medium</option><option>high</option></select></label>
                    <button className="btn col-span-2" type="submit">Save changes</button>
                  </form>
                </details>
              </article>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
