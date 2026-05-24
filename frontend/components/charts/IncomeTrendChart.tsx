"use client";

// Stacked monthly income chart.
// Input: long-format `[{period, subcategory, amount}, …]`
// Output: a stacked bar per period with one stack per subcategory.
//
// We pivot the long-format input into a wide row per period inside this
// component so the call site can stay declarative.

import {
  Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip,
  XAxis, YAxis,
} from "recharts";

import type { IncomeMonthlyPoint } from "@/lib/types";
import { compact, inr, monthLabel } from "@/lib/format";


// Stable colour wheel — keeps the same subcategory the same colour on
// every render (sorted alphabetically before mapping).
const PALETTE = [
  "#10b981", // emerald (Salary by default — biggest income)
  "#3b82f6", // brand blue
  "#8b5cf6", // violet
  "#f59e0b", // amber
  "#ec4899", // pink
  "#14b8a6", // teal
  "#f97316", // orange
  "#a3a3a3", // grey (Uncategorized fallback)
];


export default function IncomeTrendChart({
  rows,
}: { rows: IncomeMonthlyPoint[] }) {
  if (!rows.length) return null;

  // Pivot to wide format: { period, period_label, [subcat]: amount, … }.
  const subcats = Array.from(new Set(rows.map(r => r.subcategory))).sort();
  const periods: Record<string, Record<string, number>> = {};
  for (const r of rows) {
    if (!periods[r.period]) periods[r.period] = {};
    periods[r.period][r.subcategory] = (periods[r.period][r.subcategory] || 0) + r.amount;
  }
  const data = Object.entries(periods)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, vals]) => ({
      period,
      period_label: monthLabel(period),
      ...vals,
    }));

  return (
    <ResponsiveContainer width="100%" height={300}>
      <BarChart data={data} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,0,0,0.06)" />
        <XAxis dataKey="period_label" tickLine={false} axisLine={false} />
        <YAxis
          tickLine={false}
          axisLine={false}
          tickFormatter={(v: number) => compact(v)}
        />
        <Tooltip
          cursor={{ fill: "rgba(16,185,129,0.07)" }}
          contentStyle={{
            background: "#ffffff",
            border: "1px solid #e5e7eb",
            borderRadius: 8,
            color: "#111827",
            fontSize: 12,
            boxShadow: "0 4px 12px rgba(0,0,0,0.12)",
          }}
          itemStyle={{ color: "#374151" }}
          labelStyle={{ color: "#111827", fontWeight: 600 }}
          formatter={(v: number, name: string) => [inr(v), name]}
          labelFormatter={(_, items) => items?.[0]?.payload?.period_label || ""}
        />
        <Legend wrapperStyle={{ fontSize: 12, paddingTop: 4 }} />
        {subcats.map((s, i) => (
          <Bar
            key={s}
            dataKey={s}
            name={s}
            stackId="income"
            radius={i === subcats.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}
            fill={PALETTE[i % PALETTE.length]}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
