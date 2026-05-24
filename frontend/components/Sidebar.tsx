"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3, IndianRupee, LayoutDashboard, ListChecks, Sparkles, Tags, Upload,
} from "lucide-react";
import clsx from "clsx";

const NAV = [
  { href: "/",             label: "Dashboard",    Icon: LayoutDashboard },
  { href: "/upload",       label: "Upload",       Icon: Upload },
  { href: "/transactions", label: "Transactions", Icon: ListChecks },
  { href: "/categorize",   label: "Categorize",   Icon: Tags },
  { href: "/rules",        label: "Rules",        Icon: Sparkles },
  { href: "/analytics",    label: "Analytics",    Icon: BarChart3 },
];

export default function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="hidden w-60 shrink-0 border-r border-ink-200 bg-white dark:border-ink-800 dark:bg-ink-900 md:flex md:flex-col">
      {/* Branding */}
      <div className="flex items-center gap-2 px-5 py-5">
        <div className="grid h-9 w-9 place-items-center rounded-lg bg-gradient-to-br from-brand-500 to-brand-700 text-white">
          <IndianRupee className="h-5 w-5" />
        </div>
        <div>
          <p className="text-sm font-semibold tracking-tight">Finance Hub</p>
          <p className="text-[11px] text-ink-500">Personal · v2.0</p>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 pb-4">
        <ul className="space-y-1">
          {NAV.map(({ href, label, Icon }) => {
            const active = href === "/"
              ? pathname === "/"
              : pathname.startsWith(href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  className={clsx(
                    "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition",
                    active
                      ? "bg-brand-50 text-brand-700 dark:bg-brand-900/30 dark:text-brand-200"
                      : "text-ink-600 hover:bg-ink-100 hover:text-ink-900 dark:text-ink-300 dark:hover:bg-ink-800 dark:hover:text-ink-50",
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Footer hint */}
      <div className="px-5 py-3 text-[11px] text-ink-400 border-t border-ink-100 dark:border-ink-800">
        API: <code className="rounded bg-ink-100 px-1 py-0.5 dark:bg-ink-800">/api/*</code>
      </div>
    </aside>
  );
}
