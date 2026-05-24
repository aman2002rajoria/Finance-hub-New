"use client";

import {
  Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip,
  XAxis, YAxis,
} from "recharts";
import type { MonthlyRow } from "@/lib/types";
import { compact, inr, monthLabel } from "@/lib/format";

export default function MonthlySpendChart({ rows }: { rows: MonthlyRow[] }) {
  const data = rows.map(r => ({
    ...r,
    period_label: monthLabel(r.period),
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
          cursor={{ fill: "rgba(59,130,246,0.07)" }}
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
        <Bar dataKey="spend"  name="Spend"  radius={[4, 4, 0, 0]} fill="#ef4444" />
        <Bar dataKey="income" name="Income" radius={[4, 4, 0, 0]} fill="#10b981" />
      </BarChart>
    </ResponsiveContainer>
  );
}
