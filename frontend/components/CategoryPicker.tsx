"use client";

// 3-level cascading category picker.
//
// Renders three native <select>s — Category → Subcategory →
// Sub-subcategory — and a "+ Add" inline next to each. The component is
// fully controlled: parent owns the (category, subcategory,
// sub_subcategory) triple and gets called whenever any level changes.
//
// Design choices
// --------------
// * Native <select> over a custom popover: a) zero a11y work, b) works
//   inside a fixed/scrollable drawer without z-index gymnastics, and
//   c) the parent can read .value synchronously.
// * Validation is on the backend (taxonomy.validate_path). The UI is
//   permissive — picking a sub without a parent silently clears the
//   sub. This matches "in progress" editing UX.
// * "+ Add" pops a tiny prompt() rather than a modal — for personal
//   tooling, native prompt is good-enough and avoids a focus trap
//   inside the drawer.

import { useMemo, useState } from "react";

import {
  archiveCategoryNode,
  createCategoryNode,
  refreshTaxonomy,
  useTaxonomy,
} from "@/lib/api";
import type { CategoryKind, CategoryNode } from "@/lib/types";

import { Label, Select, Spinner } from "./ui";

interface Props {
  /** Top-level — "expense" or "income". Filters the tree. */
  kind: CategoryKind;
  category: string | null;
  subcategory: string | null;
  sub_subcategory: string | null;
  onChange: (next: {
    category: string | null;
    subcategory: string | null;
    sub_subcategory: string | null;
  }) => void;
  /** Optional: hide labels for compact embeds. */
  compact?: boolean;
  /** Show the kind tabs to flip between expense / income. */
  showKindToggle?: boolean;
  onKindChange?: (kind: CategoryKind) => void;
  disabled?: boolean;
}

const ADD_NEW = "__ADD_NEW__";

export function CategoryPicker(props: Props) {
  const {
    kind,
    category, subcategory, sub_subcategory,
    onChange, compact, disabled,
    showKindToggle, onKindChange,
  } = props;
  const { data: taxonomy, isLoading } = useTaxonomy();
  const [busy, setBusy] = useState(false);

  const roots = useMemo<CategoryNode[]>(() => {
    if (!taxonomy) return [];
    return (kind === "income" ? taxonomy.income : taxonomy.expense)
      .filter(n => !n.archived);
  }, [taxonomy, kind]);

  // Look-ups by NAME, since the source-of-truth in the row is a string.
  const catNode = roots.find(r => r.name === category) ?? null;
  const subNode =
    catNode?.children.find(c => !c.archived && c.name === subcategory) ?? null;
  const subSubNodes = subNode?.children.filter(c => !c.archived) ?? [];

  async function handleAdd(level: 1 | 2 | 3) {
    const promptLabel =
      level === 1 ? "New category" :
      level === 2 ? "New subcategory" :
                    "New sub-subcategory";
    const name = window.prompt(`${promptLabel} name:`);
    if (!name) return;
    const trimmed = name.trim();
    if (!trimmed) return;

    try {
      setBusy(true);
      let parent_id: number | null | undefined = null;
      if (level === 2) {
        if (!catNode) return;
        parent_id = catNode.id;
      } else if (level === 3) {
        if (!subNode) return;
        parent_id = subNode.id;
      }
      await createCategoryNode({
        name: trimmed,
        parent_id: parent_id ?? null,
        kind: level === 1 ? kind : undefined,
      });
      refreshTaxonomy();

      // Auto-select the new value.
      if (level === 1) {
        onChange({ category: trimmed, subcategory: null, sub_subcategory: null });
      } else if (level === 2) {
        onChange({ category, subcategory: trimmed, sub_subcategory: null });
      } else {
        onChange({ category, subcategory, sub_subcategory: trimmed });
      }
    } catch (e) {
      window.alert(`Could not create: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  function handleSelect(level: 1 | 2 | 3, value: string) {
    if (value === ADD_NEW) {
      void handleAdd(level);
      return;
    }
    const v = value || null;
    if (level === 1) {
      onChange({ category: v, subcategory: null, sub_subcategory: null });
    } else if (level === 2) {
      onChange({ category, subcategory: v, sub_subcategory: null });
    } else {
      onChange({ category, subcategory, sub_subcategory: v });
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-zinc-500">
        <Spinner className="h-4 w-4" /> Loading taxonomy…
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {showKindToggle ? (
        <div className="inline-flex rounded-md border border-zinc-200 text-xs dark:border-zinc-700">
          {(["expense", "income"] as CategoryKind[]).map(k => (
            <button
              key={k}
              type="button"
              onClick={() => onKindChange?.(k)}
              className={
                "px-3 py-1 " +
                (kind === k
                  ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                  : "bg-transparent text-zinc-700 dark:text-zinc-200")
              }
              disabled={disabled}
            >
              {k === "expense" ? "Expense" : "Income"}
            </button>
          ))}
        </div>
      ) : null}

      <div className={compact ? "space-y-1" : "space-y-1"}>
        {!compact && <Label>Category</Label>}
        <div className="flex items-center gap-2">
          <Select
            value={category ?? ""}
            onChange={e => handleSelect(1, e.target.value)}
            disabled={disabled || busy}
            className="flex-1"
          >
            <option value="">— Uncategorized —</option>
            {roots.map(r => (
              <option key={r.id} value={r.name}>{r.name}</option>
            ))}
            <option value={ADD_NEW}>+ Add new category…</option>
          </Select>
          {catNode ? (
            <button
              type="button"
              className="text-xs text-zinc-500 underline hover:text-rose-600"
              title={`Archive '${catNode.name}'`}
              onClick={async () => {
                if (!window.confirm(
                  `Archive '${catNode.name}'? It will be hidden from dropdowns but ` +
                  `existing transactions tagged with it remain unchanged.`,
                )) return;
                await archiveCategoryNode(catNode.id);
                refreshTaxonomy();
              }}
            >
              archive
            </button>
          ) : null}
        </div>
      </div>

      <div>
        {!compact && <Label>Subcategory</Label>}
        <Select
          value={subcategory ?? ""}
          onChange={e => handleSelect(2, e.target.value)}
          disabled={disabled || busy || !catNode}
        >
          <option value="">— none —</option>
          {catNode?.children.filter(c => !c.archived).map(c => (
            <option key={c.id} value={c.name}>{c.name}</option>
          ))}
          {catNode ? <option value={ADD_NEW}>+ Add new…</option> : null}
        </Select>
      </div>

      <div>
        {!compact && <Label>Sub-subcategory</Label>}
        <Select
          value={sub_subcategory ?? ""}
          onChange={e => handleSelect(3, e.target.value)}
          disabled={disabled || busy || !subNode}
        >
          <option value="">— none —</option>
          {subSubNodes.map(c => (
            <option key={c.id} value={c.name}>{c.name}</option>
          ))}
          {subNode ? <option value={ADD_NEW}>+ Add new…</option> : null}
        </Select>
      </div>
    </div>
  );
}
