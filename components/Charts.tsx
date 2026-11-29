"use client";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, LabelList } from "recharts";

const INK = "#303a33", ACCENT = "#a34f36", GREEN = "#64816d", GRID = "#e7ebe8", MUTED = "#68716b";
const TICK = { fontSize: 11, fill: MUTED };
const TOOLTIP = { border: "1px solid #dfe5e0", borderRadius: 5, boxShadow: "0 4px 14px rgba(32, 39, 34, 0.1)" };

export function FunnelBars({ data }: { data: { stage: string; value: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={230}>
      <BarChart data={data} layout="vertical" margin={{ left: 10, right: 40 }}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="stage" width={120} tick={{ fontSize: 12, fill: MUTED }} axisLine={false} tickLine={false} />
        <Tooltip formatter={(v: number) => v.toLocaleString("en-IN")} contentStyle={TOOLTIP} />
        <Bar dataKey="value" fill={INK} radius={[0, 2, 2, 0]}>
          <LabelList dataKey="value" position="right" formatter={(v: number) => v.toLocaleString("en-IN")} style={{ fontSize: 11, fill: INK }} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function TrendChart({ data }: { data: { week: string; registrations: number; spend: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={230}>
      <LineChart data={data} margin={{ left: 0, right: 10 }}>
        <CartesianGrid stroke={GRID} vertical={false} />
        <XAxis dataKey="week" tick={TICK} tickLine={false} axisLine={{ stroke: GRID }} />
        <YAxis yAxisId="l" tick={TICK} tickLine={false} axisLine={false} width={40} />
        <YAxis yAxisId="r" orientation="right" tick={TICK} tickLine={false} axisLine={false} width={50} />
        <Tooltip
          contentStyle={TOOLTIP}
          formatter={(value: number, name: string) => [
            name === "Spend ₹ / week" ? `₹${value.toLocaleString("en-IN")}` : value.toLocaleString("en-IN"),
            name,
          ]}
        />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Line yAxisId="l" type="monotone" dataKey="registrations" name="Registrations / week" stroke={INK} strokeWidth={2} dot={false} activeDot={{ r: 4, fill: INK, stroke: "#fff", strokeWidth: 2 }} />
        <Line yAxisId="r" type="monotone" dataKey="spend" name="Spend ₹ / week" stroke={ACCENT} strokeWidth={2} dot={false} activeDot={{ r: 4, fill: ACCENT, stroke: "#fff", strokeWidth: 2 }} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function PlanVsActual({ data }: { data: { name: string; actual: number; projected: number; plan: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={280}>
      <BarChart data={data} margin={{ left: 0, right: 10 }}>
        <CartesianGrid stroke={GRID} vertical={false} />
        <XAxis dataKey="name" tick={{ ...TICK, fontSize: 10 }} tickLine={false} axisLine={{ stroke: GRID }} interval={0} angle={-20} textAnchor="end" height={60} />
        <YAxis tick={TICK} tickLine={false} axisLine={false} width={40} />
        <Tooltip formatter={(value: number) => value.toLocaleString("en-IN")} contentStyle={TOOLTIP} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="actual" name="Attended (2025 actual)" fill={INK} />
        <Bar dataKey="projected" name="Projected attendance" fill={ACCENT} />
        <Bar dataKey="plan" name="Plan target (input)" fill={GREEN} />
      </BarChart>
    </ResponsiveContainer>
  );
}
