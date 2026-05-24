// Thin fetch wrappers + SWR hooks. We hit `/api/*` via the Next rewrite
// configured in next.config.js, so this code works the same in dev and
// behind a reverse proxy in prod.

import useSWR, { SWRResponse, mutate as globalMutate } from "swr";
import type {
  Account, BalancePoint, CCBillLink, CCPaymentCandidate, CCReconciliationRow,
  CategorizationProgress, CategorizationRule, CategoryKind, CategoryNode,
  CategoryRow, CounterpartyGroup, CounterpartyRow, CounterpartySortKey,
  CounterpartySummary, EMIPlan, EMIWithSchedule, HeadlineMetrics,
  IncomeBreakdownRow, IncomeDetail, MonthlyCategoryCell, MonthlyRow,
  NetWorthPoint, RuleConditions, RunEngineResult, TagStatusFilter, Taxonomy,
  Transaction, TransactionDetail, TransactionFilters, TransactionListResp,
  TransferCandidate,
  UploadHistoryRow, UploadResp,
} from "./types";

const BASE = "/api";

// ---------------------------------------------------------------------------
// Core fetch helpers
// ---------------------------------------------------------------------------

async function http<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const r = await fetch(BASE + path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  if (!r.ok) {
    let detail = r.statusText;
    try {
      const j = await r.json();
      detail = j.detail || JSON.stringify(j);
    } catch { /* keep statusText */ }
    throw new Error(`${r.status}: ${detail}`);
  }
  if (r.status === 204) return undefined as unknown as T;
  return (await r.json()) as T;
}

const fetcher = <T>(p: string) => http<T>(p);

function qs(params: Record<string, unknown> | undefined): string {
  if (!params) return "";
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    out.set(k, String(v));
  }
  const s = out.toString();
  return s ? `?${s}` : "";
}

// ---------------------------------------------------------------------------
// Upload
// ---------------------------------------------------------------------------

export async function uploadFiles(
  files: File[],
  options: { password?: string; force_bank?: string } = {},
): Promise<UploadResp> {
  const fd = new FormData();
  for (const f of files) fd.append("files", f, f.name);
  if (options.password)   fd.append("password", options.password);
  if (options.force_bank) fd.append("force_bank", options.force_bank);

  const r = await fetch(BASE + "/upload", { method: "POST", body: fd });
  if (!r.ok) {
    let detail = r.statusText;
    try { detail = (await r.json()).detail; } catch {}
    throw new Error(`${r.status}: ${detail}`);
  }
  return (await r.json()) as UploadResp;
}

export function useUploadHistory(): SWRResponse<UploadHistoryRow[]> {
  return useSWR<UploadHistoryRow[]>("/upload/history", fetcher);
}

// ---------------------------------------------------------------------------
// Transactions
// ---------------------------------------------------------------------------

export function useTransactions(filters?: TransactionFilters) {
  return useSWR<TransactionListResp>(
    "/transactions" + qs(filters as Record<string, unknown> | undefined),
    fetcher,
  );
}

export function useCounterparties(opts?: {
  /** @deprecated use tag_status */
  only_uncategorized?: boolean;
  tag_status?: TagStatusFilter;
  sort_by?: CounterpartySortKey;
  sort_dir?: "asc" | "desc";
}) {
  const tagStatus = opts?.tag_status
    ?? (opts?.only_uncategorized ? "untagged" : "all");
  const params = qs({
    tag_status: tagStatus === "all" ? undefined : tagStatus,
    sort_by:    opts?.sort_by,
    sort_dir:   opts?.sort_dir,
  });
  return useSWR<CounterpartyGroup[]>(
    "/transactions/counterparties" + params,
    fetcher,
  );
}

// ---------------------------------------------------------------------------
// Bulk "apply to all similar" + Excel categorisation workflow
// ---------------------------------------------------------------------------

export async function bulkApplyCategory(body: {
  kind: "vpa" | "merchant" | "description";
  value: string;
  category: string;
  subcategory?: string | null;
  sub_subcategory?: string | null;
  save_rule?: boolean;
}): Promise<{ transactions_updated: number; rule_id: number | null }> {
  return http<{ transactions_updated: number; rule_id: number | null }>(
    "/transactions/bulk-apply",
    {
      method: "POST",
      body: JSON.stringify({ save_rule: true, ...body }),
    },
  );
}

export async function recanonicalizeMerchants(): Promise<{
  transactions_scanned: number;
  merchant_changed: number;
}> {
  return http<{ transactions_scanned: number; merchant_changed: number }>(
    "/rules/recanonicalize",
    { method: "POST" },
  );
}

/** Triggers a browser download of the uncategorised-VPAs workbook. */
export async function downloadUncategorizedExcel(): Promise<void> {
  const r = await fetch(BASE + "/rules/export-uncategorized?only_uncategorized=true");
  if (!r.ok) {
    let detail = r.statusText;
    try { detail = (await r.json()).detail; } catch {}
    throw new Error(`${r.status}: ${detail}`);
  }
  const blob = await r.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "finance-hub-uncategorized.xlsx";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export interface CategoryImportError {
  row: number;
  label: string | null;
  error: string;
}

export interface CategoryImportResult {
  rows_read: number;
  rows_applied: number;
  transactions_updated: number;
  rules_created: number;
  errors: CategoryImportError[];
}

export async function importCategorizationSheet(file: File): Promise<CategoryImportResult> {
  const fd = new FormData();
  fd.append("file", file, file.name);
  const r = await fetch(BASE + "/rules/import", { method: "POST", body: fd });
  if (!r.ok) {
    let detail = r.statusText;
    try { detail = (await r.json()).detail; } catch {}
    throw new Error(`${r.status}: ${detail}`);
  }
  return (await r.json()) as CategoryImportResult;
}

export async function patchTransaction(
  id: string,
  body: Partial<{
    category: string | null;
    subcategory: string | null;
    sub_subcategory: string | null;
    is_refund: boolean;
    refund_category: string | null;
    is_internal_transfer: boolean;
    is_credit_card_payment: boolean;
    propagate_via: "vpa" | "merchant" | null;
  }>,
): Promise<Transaction> {
  return http<Transaction>(`/transactions/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

// ---------------------------------------------------------------------------
// VPA / merchant aggregate summary (Categorize-page top panel)
// ---------------------------------------------------------------------------

export function useCounterpartySummary(
  vpa: string | null,
  merchant: string | null,
) {
  const key =
    vpa     ? `/transactions/vpa-summary?vpa=${encodeURIComponent(vpa)}` :
    merchant ? `/transactions/vpa-summary?merchant_name=${encodeURIComponent(merchant)}` :
    null;
  return useSWR<CounterpartySummary>(key, fetcher);
}

// ---------------------------------------------------------------------------
// Single transaction detail (right-hand drawer)
// ---------------------------------------------------------------------------

export function useTransactionDetail(id: string | null) {
  return useSWR<TransactionDetail>(
    id ? `/transactions/${id}/detail` : null,
    fetcher,
  );
}

// ---------------------------------------------------------------------------
// Internal-transfer manual linking
// ---------------------------------------------------------------------------

export async function getTransferCandidates(id: string): Promise<TransferCandidate[]> {
  return http<TransferCandidate[]>(`/transactions/${id}/transfer-candidates`);
}

export async function linkInternalTransfer(id: string, partner_id: string) {
  return http<{ status: string }>(`/transactions/${id}/link-internal-transfer`, {
    method: "POST",
    body: JSON.stringify({ partner_id }),
  });
}

export async function unlinkInternalTransfer(id: string) {
  return http<{ status: string }>(`/transactions/${id}/unlink-internal-transfer`, {
    method: "POST",
  });
}

// ---------------------------------------------------------------------------
// CC bill payment mapping
// ---------------------------------------------------------------------------

export async function getCCPaymentCandidates(id: string): Promise<CCPaymentCandidate[]> {
  return http<CCPaymentCandidate[]>(`/transactions/${id}/cc-payment-candidates`);
}

export async function markCCPayment(
  id: string,
  cc_account_name: string,
  billing_month: string,
): Promise<CCBillLink> {
  return http<CCBillLink>(`/transactions/${id}/mark-cc-payment`, {
    method: "POST",
    body: JSON.stringify({ cc_account_name, billing_month }),
  });
}

export async function unlinkCCPayment(id: string) {
  return http<{ status: string }>(`/transactions/${id}/unlink-cc-payment`, {
    method: "POST",
  });
}

export function useCCReconciliation() {
  return useSWR<CCReconciliationRow[]>("/analytics/cc-reconciliation", fetcher);
}

export function useIncomeBreakdown(dr?: DateRange) {
  return useSWR<IncomeBreakdownRow[]>(
    `/analytics/income-breakdown${analyticsQS(dr)}`,
    fetcher,
  );
}

export function useIncomeDetail(dr?: DateRange) {
  return useSWR<IncomeDetail>(
    `/analytics/income-detail${analyticsQS(dr)}`,
    fetcher,
  );
}

export function useMonthlyByCategory(topN = 5, dr?: DateRange) {
  return useSWR<MonthlyCategoryCell[]>(
    `/analytics/monthly-by-category${qs({ top_n: topN, date_from: dr?.date_from, date_to: dr?.date_to })}`,
    fetcher,
  );
}

// ---------------------------------------------------------------------------
// Category taxonomy (3-level)
// ---------------------------------------------------------------------------

export function useTaxonomy(): SWRResponse<Taxonomy> {
  return useSWR<Taxonomy>("/categories", fetcher);
}

export async function createCategoryNode(body: {
  name: string;
  parent_id?: number | null;
  kind?: CategoryKind;
}): Promise<CategoryNode> {
  return http<CategoryNode>("/categories", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function renameCategoryNode(
  id: number,
  new_name: string,
): Promise<{ status: string; transactions_updated: number }> {
  return http<{ status: string; transactions_updated: number }>(
    `/categories/${id}/rename`,
    { method: "PATCH", body: JSON.stringify({ new_name }) },
  );
}

export async function archiveCategoryNode(id: number) {
  return http<{ status: string }>(`/categories/${id}/archive`, {
    method: "POST",
  });
}

export async function restoreCategoryNode(id: number) {
  return http<{ status: string }>(`/categories/${id}/restore`, {
    method: "POST",
  });
}

// Triggers SWR refresh after a taxonomy mutation.
export function refreshTaxonomy() {
  globalMutate("/categories");
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

export function useRules(): SWRResponse<CategorizationRule[]> {
  return useSWR<CategorizationRule[]>("/rules", fetcher);
}

export async function upsertRule(body: {
  rule_type: "vpa" | "keyword" | "merchant" | "heuristic";
  rule_value?: string | null;
  category: string;
  subcategory?: string | null;
  sub_subcategory?: string | null;
  name?: string | null;
  description?: string | null;
  enabled?: boolean;
  priority?: number;
  conditions?: RuleConditions | null;
  propagate?: boolean;
}): Promise<CategorizationRule> {
  return http<CategorizationRule>("/rules", {
    method: "POST",
    body: JSON.stringify({ propagate: true, enabled: true, ...body }),
  });
}

export async function toggleRule(
  id: number,
  enabled: boolean,
): Promise<CategorizationRule> {
  return http<CategorizationRule>(`/rules/${id}/toggle`, {
    method: "PATCH",
    body: JSON.stringify({ enabled }),
  });
}

export async function deleteRule(id: number, clear_transactions = false) {
  return http<{ deleted: number; rows_cleared: number }>(
    `/rules/${id}?clear_transactions=${clear_transactions}`,
    { method: "DELETE" },
  );
}

export async function reapplyRules(): Promise<{ rows_updated: number }> {
  return http<{ rows_updated: number }>("/rules/reapply", { method: "POST" });
}

export async function runRuleEngine(): Promise<RunEngineResult> {
  return http<RunEngineResult>("/rules/run-engine", { method: "POST" });
}

// ---------------------------------------------------------------------------
// System (admin)
// ---------------------------------------------------------------------------

export interface ResetSummary {
  transactions_deleted: number;
  accounts_deleted:     number;
  emi_records_deleted:  number;
  uploads_deleted:      number;
  rules_preserved:      number;
}

export async function resetSystem(): Promise<ResetSummary> {
  return http<ResetSummary>("/system/reset", { method: "POST" });
}

// ---------------------------------------------------------------------------
// EMI
// ---------------------------------------------------------------------------

export function useEMIPlans(): SWRResponse<EMIPlan[]> {
  return useSWR<EMIPlan[]>("/emi", fetcher);
}

export async function createEMI(body: {
  txn_id: string;
  tenure_months: number;
  start_date?: string;
  note?: string;
}): Promise<EMIWithSchedule> {
  return http<EMIWithSchedule>("/emi", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function deleteEMI(txn_id: string) {
  return http<{ deleted: number }>(`/emi/${txn_id}`, { method: "DELETE" });
}

export function useEMISchedule(txn_id: string | null) {
  return useSWR<EMIWithSchedule>(
    txn_id ? `/emi/${txn_id}/schedule` : null,
    fetcher,
  );
}

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------

/** Optional date window shared by every analytics hook on the dashboard. */
export interface DateRange {
  date_from?: string;   // ISO yyyy-mm-dd
  date_to?: string;
}

const analyticsQS = (dr?: DateRange) =>
  qs({ date_from: dr?.date_from, date_to: dr?.date_to });

export const useAccounts     = () => useSWR<Account[]>("/analytics/accounts", fetcher);
export const useHeadline     = (dr?: DateRange) =>
  useSWR<HeadlineMetrics>(`/analytics/headline${analyticsQS(dr)}`, fetcher);
export const useMonthly      = (dr?: DateRange) =>
  useSWR<MonthlyRow[]>(`/analytics/monthly${analyticsQS(dr)}`, fetcher);
export const useCategories   = (dr?: DateRange) =>
  useSWR<CategoryRow[]>(`/analytics/categories${analyticsQS(dr)}`, fetcher);
export const useBalanceTrend = (dr?: DateRange) =>
  useSWR<BalancePoint[]>(`/analytics/balance-trend${analyticsQS(dr)}`, fetcher);
export const useNetWorth     = (dr?: DateRange) =>
  useSWR<NetWorthPoint[]>(`/analytics/net-worth${analyticsQS(dr)}`, fetcher);
export const useTopCounterparties = (limit = 20, dr?: DateRange) =>
  useSWR<CounterpartyRow[]>(
    `/analytics/counterparties${qs({ limit, date_from: dr?.date_from, date_to: dr?.date_to })}`,
    fetcher,
  );
export const useProgress = (dr?: DateRange) =>
  useSWR<CategorizationProgress>(
    `/analytics/categorization-progress${analyticsQS(dr)}`,
    fetcher,
  );

// ---------------------------------------------------------------------------
// Cache invalidation helpers — call after a mutation
// ---------------------------------------------------------------------------

export function invalidateAll() {
  // SWR matches keys by exact string by default; ours all start with '/'.
  // Trigger a global revalidation by re-fetching everything cached.
  globalMutate(
    (key) => typeof key === "string" && key.startsWith("/"),
    undefined,
    { revalidate: true },
  );
}
