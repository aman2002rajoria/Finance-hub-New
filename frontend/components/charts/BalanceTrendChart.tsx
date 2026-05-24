"use client";

import {
  CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip,
  XAxis, YAxis,
} from "recharts";
import type { BalancePoint } from "@/lib/types";
import { compact, inr, shortDate } from "@/lib/format";

const COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#8b5cf6", "#ef4444"];

// Pivot the long-form points into wide form keyed by date.
function pivot(points: BalancePoint[]): { rows: any[]; accounts: string[] } {
  const accounts = Array.from(new Set(points.map(p => p.account_name))).sort();
  const byDate = new Map<string, any>();
  for (const p of points) {
    if (!byDate.has(p.date)) byDate.set(p.date, { date: p.date });
    byDate.get(p.date)![p.account_name] = p.balance;
  }
  const dates = Array.from(byDate.keys()).sort();
  // Forward-fill so disconnected dots don't drop to zero.
  const running: Record<string, number | null> = {};
  for (const a of accounts) running[a] = null;
  const rows = dates.map(d => {
    const row = { ...byDate.get(d) };
    for (const a of accounts) {
      if (row[a] != null) running[a] = row[a];
      else if (running[a] != null) row[a] = running[a];
    }
    return row;
  });
  return { rows, accounts };
}

export default function BalanceTrendChart({ points }: { points: BalancePoint[] }) {
  const { rows, accounts } = pivot(points);
  return (
    <ResponsiveContainer width="100%" height={320}>
      <LineChart data={rows} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,0,0,0.06)" />
        <XAxis
          dataKey="date"
          tickLine={false}
          axisLine={false}
          tickFormatter={shortDate}
          minTickGap={40}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          tickFormatter={(v: number) => compact(v)}
        />
        <Tooltip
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
          formatter={(v: number, n: string) => [inr(v), n]}
          labelFormatter={(l) => shortDate(String(l))}
        />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        {accounts.map((a, i) => (
          <Line
            key={a}
            type="monotone"
            dataKey={a}
            stroke={COLORS[i % COLORS.length]}
            dot={false}
            strokeWidth={2}
            connectNulls
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
