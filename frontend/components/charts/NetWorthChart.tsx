"use client";

import {
  Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import type { NetWorthPoint } from "@/lib/types";
import { compact, inr, shortDate } from "@/lib/format";

export default function NetWorthChart({ points }: { points: NetWorthPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <AreaChart data={points} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="nw-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%"   stopColor="#3b82f6" stopOpacity={0.45} />
            <stop offset="100%" stopColor="#3b82f6" stopOpacity={0.02} />
          </linearGradient>
        </defs>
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
          formatter={(v: number) => [inr(v), "Net worth"]}
          labelFormatter={(l) => shortDate(String(l))}
        />
        <Area
          type="monotone"
          dataKey="net_worth"
          stroke="#3b82f6"
          strokeWidth={2}
          fill="url(#nw-grad)"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
