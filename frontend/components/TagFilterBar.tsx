"use client";

import clsx from "clsx";
import { Filter } from "lucide-react";

import type { TagStatusFilter } from "@/lib/types";

const OPTIONS: { id: TagStatusFilter; label: string }[] = [
  { id: "all",      label: "All" },
  { id: "untagged", label: "Untagged" },
  { id: "tagged",   label: "Tagged" },
];

export function TagFilterBar({
  value,
  onChange,
  label = "Show",
}: {
  value: TagStatusFilter;
  onChange: (v: TagStatusFilter) => void;
  label?: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Filter className="h-3.5 w-3.5 text-ink-400" />
      <span className="text-xs text-ink-500">{label}</span>
      {OPTIONS.map(opt => (
        <button
          key={opt.id}
          type="button"
          onClick={() => onChange(opt.id)}
          className={clsx(
            "rounded-full px-2.5 py-0.5 text-xs font-medium transition",
            value === opt.id
              ? "bg-brand-600 text-white"
              : "bg-ink-100 text-ink-600 hover:bg-ink-200 dark:bg-ink-800 dark:text-ink-300 dark:hover:bg-ink-700",
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
