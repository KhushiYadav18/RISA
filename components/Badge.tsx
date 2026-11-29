const STYLE: Record<string, string> = {
  scale: "bg-scale text-white", change: "bg-change text-white", stop: "bg-stop text-white", watch: "bg-line text-ink",
};
export default function Badge({ action }: { action: string }) {
  const label = action === "stop" ? "Pause / cut" : action === "change" ? "Improve" : action === "watch" ? "Monitor" : "Scale";
  return <span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${STYLE[action] ?? STYLE.watch}`}>{label}</span>;
}