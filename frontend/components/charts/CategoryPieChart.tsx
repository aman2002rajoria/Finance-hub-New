"use client";

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import type { CategoryRow } from "@/lib/types";
import { inr } from "@/lib/format";

const PALETTE = [
  "#3b82f6", "#10b981", "#f59e0b", "#8b5cf6", "#ef4444",
  "#06b6d4", "#ec4899", "#84cc16", "#f97316", "#14b8a6",
  "#6366f1", "#a855f7", "#22d3ee", "#fb923c", "#a3a3a3",
];

export default function CategoryPieChart({ rows }: { rows: CategoryRow[] }) {
  // Top 10 categories + lump rest into "Other".
  const sorted = [...rows].sort((a, b) => b.amount - a.amount);
  const top = sorted.slice(0, 10);
  const restAmt = sorted.slice(10).reduce((acc, r) => acc + r.amount, 0);
  const data = restAmt > 0
    ? [...top, { category: "Other", amount: restAmt, txn_count: 0 }]
    : top;

  return (
    <ResponsiveContainer width="100%" height={300}>
      <PieChart>
        <Pie
          data={data}
          dataKey="amount"
          nameKey="category"
          cx="50%" cy="50%"
          innerRadius={60}
          outerRadius={100}
          paddingAngle={2}
        >
          {data.map((_, i) => (
            <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
          ))}
        </Pie>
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
          formatter={(v: number, n: string) => {
            const total = data.reduce((s, d) => s + d.amount, 0);
            const pctStr = total > 0 ? ` (${((v / total) * 100).toFixed(1)}%)` : "";
            return [`${inr(v)}${pctStr}`, n];
          }}
        />
      </PieChart>
    </ResponsiveContainer>
  );
}
