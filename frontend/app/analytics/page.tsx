"use client";

import clsx from "clsx";
import {
  ArrowUpRight, Calendar, CheckCircle2, CreditCard, Receipt, Repeat,
  SplitSquareHorizontal, Wallet,
} from "lucide-react";
import { useMemo, useState } from "react";

import BalanceTrendChart from "@/components/charts/BalanceTrendChart";
import CategoryPieChart from "@/components/charts/CategoryPieChart";
import IncomeTrendChart from "@/components/charts/IncomeTrendChart";
import MonthlySpendChart from "@/components/charts/MonthlySpendChart";
import NetWorthChart from "@/components/charts/NetWorthChart";
import { Button, Card, CardTitle, Chip, EmptyState, Input, Label, Spinner } from "@/components/ui";
import {
  DateRange, useBalanceTrend, useCategories, useCCReconciliation, useHeadline,
  useIncomeDetail, useMonthly, useMonthlyByCategory, useNetWorth,
  useTopCounterparties,
} from "@/lib/api";
import { inr, pct } from "@/lib/format";

// Quick-range helpers
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const lastNMonths = (n: number): DateRange => {
  const to   = new Date();
  const from = new Date();
  from.setMonth(from.getMonth() - n);
  return { date_from: iso(from), date_to: iso(to) };
};

// Months we offer as "Last N" presets, in display order.
const PRESET_MONTHS = [1, 3, 6, 12] as const;
type PresetMonths = (typeof PRESET_MONTHS)[number];

// Friendly subtitle e.g. "Jan 2026 → Jun 2026" or "Last 6 months · all time"
function describeRange(dr: DateRange, preset: PresetMonths | null): string {
  if (preset !== null) {
    return preset === 1 ? "Last 1 month" : `Last ${preset} months`;
  }
  if (!dr.date_from && !dr.date_to) return "All time";
  const from = dr.date_from ? new Date(dr.date_from) : null;
  const to   = dr.date_to   ? new Date(dr.date_to)   : null;
  const fmt = (d: Date) =>
    d.toLocaleDateString("en-IN", { month: "short", year: "numeric" });
  if (from && to)  return `${fmt(from)} → ${fmt(to)}`;
  if (from && !to) return `${fmt(from)} → today`;
  if (!from && to) return `start → ${fmt(to)}`;
  return "All time";
}

export default function AnalyticsPage() {
  // A single DateRange drives every data hook on this page.
  const [dr, setDr] = useState<DateRange>({});

  // Quick-range active indicator
  const activeQ = useMemo<PresetMonths | null>(() => {
    if (!dr.date_from || !dr.date_to) return null;
    const from = new Date(dr.date_from);
    const to   = new Date(dr.date_to);
    const diff = Math.round(
      (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth()),
    );
    return (PRESET_MONTHS as readonly number[]).includes(diff) ? (diff as PresetMonths) : null;
  }, [dr]);

  const isAllTime = !dr.date_from && !dr.date_to;
  const subtitle = describeRange(dr, activeQ);

  const { data: head }      = useHeadline(dr);
  const { data: monthly }   = useMonthly(dr);
  const { data: cats }      = useCategories(dr);
  const { data: balances }  = useBalanceTrend(dr);
  const { data: nw }        = useNetWorth(dr);
  const { data: top }       = useTopCounterparties(20, dr);
  const { data: recon }     = useCCReconciliation();
  const { data: incomeDetail } = useIncomeDetail(dr);
  const { data: monCat }    = useMonthlyByCategory(5, dr);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Analytics</h1>
          <p className="text-sm text-ink-500">
            Spend, income, balances and merchant trends — EMI-aware, double-counting-safe.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs uppercase tracking-wide text-ink-500">Showing data:</span>
          <Chip tone="blue" className="text-sm">
            <Calendar className="h-3.5 w-3.5" />
            {subtitle}
          </Chip>
        </div>
      </header>

      {/* ── Global date filter ────────────────────────────────────────── */}
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex items-center gap-1.5 text-sm font-medium text-ink-600 dark:text-ink-300">
            <Calendar className="h-4 w-4" />
            Date range
          </div>

          {/* Quick-range chips */}
          {PRESET_MONTHS.map(n => (
            <button
              key={n}
              onClick={() => {
                if (activeQ === n) { setDr({}); } else { setDr(lastNMonths(n)); }
              }}
              className={clsx(
                "rounded-full px-3 py-0.5 text-xs font-medium transition",
                activeQ === n
                  ? "bg-brand-600 text-white"
                  : "bg-ink-100 text-ink-600 hover:bg-ink-200 dark:bg-ink-800 dark:text-ink-300 dark:hover:bg-ink-700",
              )}
            >
              Last {n}M
            </button>
          ))}
          <button
            onClick={() => setDr({})}
            className={clsx(
              "rounded-full px-3 py-0.5 text-xs font-medium transition",
              isAllTime
                ? "bg-brand-600 text-white"
                : "bg-ink-100 text-ink-600 hover:bg-ink-200 dark:bg-ink-800 dark:text-ink-300 dark:hover:bg-ink-700",
            )}
          >
            All time
          </button>

          <span className="h-4 w-px bg-ink-200 dark:bg-ink-700" />

          {/* Custom range */}
          <div className="flex items-end gap-2">
            <div>
              <Label>From</Label>
              <Input
                type="date"
                value={dr.date_from || ""}
                onChange={(e) => setDr(prev => ({ ...prev, date_from: e.target.value || undefined }))}
                className="!w-36 !py-1 !text-xs"
              />
            </div>
            <div>
              <Label>To</Label>
              <Input
                type="date"
                value={dr.date_to || ""}
                onChange={(e) => setDr(prev => ({ ...prev, date_to: e.target.value || undefined }))}
                className="!w-36 !py-1 !text-xs"
              />
            </div>
          </div>

          {!isAllTime && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setDr({})}
            >
              Clear
            </Button>
          )}
        </div>
        <p className="mt-3 text-xs text-ink-500">
          Every chart and KPI on this page recalculates from the selected
          range. Balance / net-worth values use the full history but clip
          the visible window so the first point already shows the
          carry-forward balance.
        </p>
      </Card>

      {/* ── KPI strip ─────────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Stat
          label="Total spend"
          value={head ? inr(head.total_spend) : "—"}
          sub={head ? `${inr(head.spend_from_emi)} from EMIs` : ""}
          Icon={Receipt}
        />
        <Stat
          label="Total income"
          value={head ? inr(head.total_income) : "—"}
          sub={head ? `${head.total_txns.toLocaleString()} txns` : ""}
          Icon={Wallet}
        />
        <Stat
          label="Net savings"
          value={head ? inr(head.net) : "—"}
          sub={head ? `${pct(head.savings_rate_pct)} rate` : ""}
          Icon={ArrowUpRight}
          positive={head ? head.net >= 0 : undefined}
        />
        <Stat
          label="Internal transfers"
          value={head ? String(head.internal_transfers) : "—"}
          sub="excluded from all calcs"
          Icon={Repeat}
          muted
        />
        <Stat
          label="CC bill payments"
          value={head ? String(head.credit_card_payments) : "—"}
          sub="excluded (prevents double-count)"
          Icon={CreditCard}
          muted
        />
      </div>

      {/* Exclusion explanation banner — only shown when there's data to explain. */}
      {head && (head.internal_transfers > 0 || head.credit_card_payments > 0) && (
        <div className="flex flex-wrap gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-800 dark:border-blue-900/40 dark:bg-blue-900/20 dark:text-blue-200">
          <span className="font-semibold">Clean calculation note:</span>
          {head.internal_transfers > 0 && (
            <span>
              <b>{head.internal_transfers}</b> internal transfers are fully excluded (not counted as income or expense).
            </span>
          )}
          {head.credit_card_payments > 0 && (
            <span>
              <b>{head.credit_card_payments}</b> CC bill payment{head.credit_card_payments > 1 ? "s" : ""} are excluded — only the underlying card transactions count.
            </span>
          )}
        </div>
      )}

      {/* Monthly + Category */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardTitle>Monthly spend vs income</CardTitle>
          <div className="mt-3">
            {monthly ? (
              monthly.length ? <MonthlySpendChart rows={monthly} /> : <EmptyState title="No monthly data." />
            ) : <Spinner className="h-5 w-5" />}
          </div>
        </Card>
        <Card>
          <CardTitle>Category breakdown</CardTitle>
          <div className="mt-3">
            {cats ? (
              cats.length ? <CategoryPieChart rows={cats} /> : <EmptyState title="Nothing categorised." />
            ) : <Spinner className="h-5 w-5" />}
          </div>
          {cats && cats.length > 0 && (
            <div className="mt-3 max-h-44 overflow-y-auto">
              <table className="w-full text-xs">
                <tbody>
                  {cats.slice(0, 10).map(c => (
                    <tr key={c.category} className="border-b border-ink-100/70 dark:border-ink-800/60">
                      <td className="py-1.5 text-ink-700 dark:text-ink-200">{c.category}</td>
                      <td className="py-1.5 text-right text-ink-500">{c.txn_count}</td>
                      <td className="py-1.5 text-right font-medium">{inr(c.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {/* Income dashboard — totals, breakdown, refunds (separate), monthly trend */}
      <IncomeDashboard data={incomeDetail} />

      {/* Top-5 monthly category trend */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-1">
        <Card>
          <CardTitle>Top 5 categories by month</CardTitle>
          <p className="mt-1 text-xs text-ink-500">
            Refund-adjusted spend — credits flagged as refunds subtract from
            their category bucket.
          </p>
          {!monCat && <Spinner className="h-4 w-4" />}
          {monCat && monCat.length === 0 && (
            <EmptyState title="No spend in any category yet." />
          )}
          {monCat && monCat.length > 0 && (
            <div className="mt-3 max-h-72 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="text-ink-500">
                  <tr className="border-b border-ink-100/70 dark:border-ink-800/60">
                    <th className="py-1.5 pr-2 text-left">Month</th>
                    <th className="py-1.5 pr-2 text-left">Category</th>
                    <th className="py-1.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {monCat.map((c, i) => (
                    <tr
                      key={`${c.period}|${c.category}|${i}`}
                      className="border-b border-ink-100/70 dark:border-ink-800/60"
                    >
                      <td className="py-1.5 pr-2 font-mono text-[10px] text-ink-500">{c.period}</td>
                      <td className="py-1.5 pr-2 text-ink-700 dark:text-ink-200">{c.category}</td>
                      <td className={clsx(
                        "py-1.5 text-right font-medium tabular-nums",
                        c.amount < 0 ? "text-emerald-600" : "",
                      )}>
                        {inr(c.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {/* Balances + Net worth */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardTitle>Savings balance trend</CardTitle>
          <div className="mt-3">
            {balances ? (
              balances.length ? <BalanceTrendChart points={balances} /> : <EmptyState title="No balances yet." />
            ) : <Spinner className="h-5 w-5" />}
          </div>
        </Card>
        <Card>
          <CardTitle>Net worth</CardTitle>
          <div className="mt-3">
            {nw ? (
              nw.length ? <NetWorthChart points={nw} /> : <EmptyState title="No net-worth data." />
            ) : <Spinner className="h-5 w-5" />}
          </div>
          {nw && nw.length > 0 && (
            <div className="mt-3 flex items-baseline justify-between">
              <p className="text-xs text-ink-500">Latest</p>
              <p className="text-xl font-semibold">{inr(nw[nw.length - 1].net_worth)}</p>
            </div>
          )}
        </Card>
      </div>

      {/* CC bill reconciliation — month vs payment, per CC account. */}
      <Card>
        <div className="flex items-center justify-between">
          <CardTitle>Credit card reconciliation</CardTitle>
          {recon === undefined && <Spinner className="h-4 w-4" />}
        </div>
        <p className="mt-1 text-xs text-ink-500">
          Compares each month's CC spend with the bill payment you've attributed
          to that statement. A non-zero difference means the savings-side
          payment is missing — or one of your statement PDFs hasn't been
          uploaded yet.
        </p>
        {recon && recon.length === 0 && (
          <EmptyState
            title="No CC activity yet."
            hint="Upload a credit-card statement to see this view."
          />
        )}
        {recon && recon.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="text-xs uppercase tracking-wide text-ink-500">
                <tr className="border-b border-ink-200 dark:border-ink-800">
                  <th className="py-2 pr-3 text-left">Month</th>
                  <th className="py-2 pr-3 text-left">CC account</th>
                  <th className="py-2 pr-3 text-right">Spend</th>
                  <th className="py-2 pr-3 text-right">Paid</th>
                  <th className="py-2 pr-3 text-right">Difference</th>
                  <th className="py-2 pr-3 text-right">Txns</th>
                  <th className="py-2 pr-3 text-left">Status</th>
                </tr>
              </thead>
              <tbody>
                {recon.map((r, i) => (
                  <tr key={i} className="border-b border-ink-100/70 dark:border-ink-800/60">
                    <td className="py-2 pr-3 font-mono text-xs">{r.billing_month}</td>
                    <td className="py-2 pr-3">
                      <Chip tone="violet"><CreditCard className="h-3 w-3" /> {r.cc_account_name}</Chip>
                    </td>
                    <td className="py-2 pr-3 text-right font-medium text-rose-600">{inr(r.spend)}</td>
                    <td className="py-2 pr-3 text-right font-medium text-emerald-600">{inr(r.paid)}</td>
                    <td className={clsx(
                      "py-2 pr-3 text-right font-semibold tabular-nums",
                      Math.abs(r.difference) < 1 ? "text-emerald-600"
                        : r.difference > 0 ? "text-amber-600"
                        : "text-rose-600",
                    )}>
                      {inr(r.difference)}
                    </td>
                    <td className="py-2 pr-3 text-right text-ink-500">{r.txn_count}</td>
                    <td className="py-2 pr-3">
                      {Math.abs(r.difference) < 1 ? (
                        <Chip tone="green"><CheckCircle2 className="h-3 w-3" /> reconciled</Chip>
                      ) : !r.paid_known ? (
                        <Chip tone="amber">no payment linked</Chip>
                      ) : (
                        <Chip tone="amber">mismatch</Chip>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Top counterparties */}
      <Card>
        <CardTitle>Top counterparties by spend</CardTitle>
        {!top && <Spinner className="h-4 w-4" />}
        {top && top.length === 0 && <EmptyState title="No spend data." />}
        {top && top.length > 0 && (
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            {top.map((cp, i) => {
              const max = top[0].amount || 1;
              const pctW = Math.max(2, (cp.amount / max) * 100);
              return (
                <div key={cp.counterparty + i} className="rounded-lg border border-ink-100 p-3 dark:border-ink-800">
                  <div className="mb-1 flex items-baseline justify-between">
                    <p className="truncate font-medium" title={cp.counterparty}>{cp.counterparty}</p>
                    <p className="text-sm font-semibold">{inr(cp.amount)}</p>
                  </div>
                  <div className="mb-1 h-1.5 w-full rounded-full bg-ink-100 dark:bg-ink-800">
                    <div className="h-full rounded-full bg-brand-500" style={{ width: `${pctW}%` }} />
                  </div>
                  <Chip>{cp.txn_count} txns</Chip>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Income dashboard — totals + breakdown + refunds-separate + monthly trend
// ---------------------------------------------------------------------------

function IncomeDashboard({ data }: { data: import("@/lib/types").IncomeDetail | undefined }) {
  if (!data) {
    return (
      <Card>
        <CardTitle>Income dashboard</CardTitle>
        <div className="mt-3"><Spinner className="h-5 w-5" /></div>
      </Card>
    );
  }

  const incomeTotal  = data.total_income;
  const refundsTotal = data.total_refunds;
  // Order subcategories by amount desc — already done server-side, but
  // pre-compute the max here so we can render a relative bar chart.
  const subs = data.by_subcategory;
  const maxSub = subs.reduce((m, r) => Math.max(m, r.amount), 0) || 1;
  const refunds = data.refunds_by_category;
  const maxRefund = refunds.reduce((m, r) => Math.max(m, r.amount), 0) || 1;

  return (
    <div className="space-y-4">
      {/* Top-line totals */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card className="bg-gradient-to-br from-emerald-50/60 to-white dark:from-emerald-900/20 dark:to-ink-900">
          <p className="text-xs uppercase tracking-wide text-ink-500">Total income</p>
          <p className="mt-1 text-3xl font-semibold tabular-nums text-emerald-600">
            {inr(incomeTotal)}
          </p>
          <p className="mt-1 text-xs text-ink-500">
            Salary, Interest, Dividends, Pocket Money, Scholarship and any other
            credit you've tagged as income. Refunds are <strong>not</strong> mixed in.
          </p>
        </Card>
        <Card className="bg-gradient-to-br from-amber-50/60 to-white dark:from-amber-900/20 dark:to-ink-900">
          <p className="text-xs uppercase tracking-wide text-ink-500">Refunds (separate)</p>
          <p className="mt-1 text-3xl font-semibold tabular-nums text-amber-700 dark:text-amber-300">
            {inr(refundsTotal)}
          </p>
          <p className="mt-1 text-xs text-ink-500">
            Cashbacks / paybacks / vendor refunds. These reduce spend in their
            original category — they don't bump your income.
          </p>
        </Card>
      </div>

      {/* Breakdown side-by-side */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>Income by source</CardTitle>
          <p className="mt-1 text-xs text-ink-500">
            Each row is a subcategory under Income (or "Uncategorized Income"
            for credits you haven't tagged yet).
          </p>
          {subs.length === 0 ? (
            <EmptyState title="No income tagged yet." hint="Tag a credit row as Income → Salary / Interest / …" />
          ) : (
            <div className="mt-3 space-y-2">
              {subs.map(row => {
                const w = Math.max(2, (row.amount / maxSub) * 100);
                return (
                  <div key={row.subcategory} className="rounded-lg border border-ink-100 p-3 dark:border-ink-800">
                    <div className="mb-1 flex items-baseline justify-between">
                      <p className="font-medium">{row.subcategory}</p>
                      <p className="text-sm font-semibold text-emerald-600">{inr(row.amount)}</p>
                    </div>
                    <div className="mb-1 h-1.5 w-full rounded-full bg-ink-100 dark:bg-ink-800">
                      <div className="h-full rounded-full bg-emerald-500" style={{ width: `${w}%` }} />
                    </div>
                    <Chip>{row.txn_count} txns</Chip>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card>
          <CardTitle>Refunds by category</CardTitle>
          <p className="mt-1 text-xs text-ink-500">
            Refunds keyed by the spend bucket they offset (Food refunds, Travel
            refunds, …). "Uncategorized" means the row is flagged a refund but
            you haven't picked the offset category yet.
          </p>
          {refunds.length === 0 ? (
            <EmptyState title="No refunds in this date range." />
          ) : (
            <div className="mt-3 space-y-2">
              {refunds.map(row => {
                const w = Math.max(2, (row.amount / maxRefund) * 100);
                return (
                  <div key={row.category} className="rounded-lg border border-amber-100 p-3 dark:border-amber-900/40">
                    <div className="mb-1 flex items-baseline justify-between">
                      <p className="font-medium">{row.category}</p>
                      <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">{inr(row.amount)}</p>
                    </div>
                    <div className="mb-1 h-1.5 w-full rounded-full bg-ink-100 dark:bg-ink-800">
                      <div className="h-full rounded-full bg-amber-500" style={{ width: `${w}%` }} />
                    </div>
                    <Chip tone="amber">{row.txn_count} txns</Chip>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {/* Monthly trend */}
      <Card>
        <CardTitle>Monthly income trend</CardTitle>
        <p className="mt-1 text-xs text-ink-500">
          Stacked monthly bars by income subcategory — read at a glance whether
          interest income is growing while salary stays flat, etc.
        </p>
        <div className="mt-3">
          {data.monthly_trend.length === 0
            ? <EmptyState title="Not enough months of income data yet." />
            : <IncomeTrendChart rows={data.monthly_trend} />}
        </div>
      </Card>
    </div>
  );
}


function Stat({
  label, value, sub, Icon, positive, muted,
}: {
  label: string;
  value: string;
  sub?: string;
  Icon: any;
  positive?: boolean;
  muted?: boolean;
}) {
  const valueColor = muted
    ? "text-ink-500"
    : positive === true
    ? "text-emerald-600 dark:text-emerald-400"
    : positive === false
    ? "text-rose-600 dark:text-rose-400"
    : "";
  const iconBg = muted
    ? "bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-400"
    : "bg-brand-50 text-brand-700 dark:bg-brand-900/30 dark:text-brand-300";
  return (
    <Card className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs uppercase tracking-wide text-ink-500">{label}</p>
        <p className={clsx("mt-1 text-xl font-semibold tracking-tight tabular-nums", valueColor)}>
          {value}
        </p>
        {sub && <p className="mt-0.5 text-xs text-ink-500">{sub}</p>}
      </div>
      <div className={clsx("grid h-10 w-10 shrink-0 place-items-center rounded-xl", iconBg)}>
        <Icon className="h-5 w-5" />
      </div>
    </Card>
  );
}
