import { DEFAULT_AS_OF } from "@/lib/metrics";

// GET form: reloads the page "as of" a past day (end of day, IST). No later outcome appears in an earlier view.
export default function AsOf({ value }: { value?: string }) {
  return (
    <form className="flex items-end gap-2" method="get">
      <label className="text-xs text-muted">
        View as of (end of day, IST)
        <input type="date" name="asof" defaultValue={value ?? DEFAULT_AS_OF} min="2025-01-15" max="2025-04-20" className="input mt-1 block" />
      </label>
      <button className="btn" type="submit">Apply</button>
    </form>
  );
}
