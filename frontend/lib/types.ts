// Mirror of the Pydantic schemas in backend/api/schemas.py.
// Kept in sync manually — when you change a schema there, update here.

export type AccountType = "savings" | "credit_card";
export type TxnType = "debit" | "credit";
export type RuleType = "vpa" | "keyword" | "merchant" | "heuristic";

// `categorization_source` values stamped on every transaction by the
// rule engine / manual flow. Drives the small audit chip in the UI.
export type CategorizationSource =
  | "manual"
  | "excel_import"
  | "vpa_mapping"
  | "merchant_mapping"
  | "keyword_rule"
  | "rule_engine"
  | "auto_income"
  | "ai";

export interface Account {
  id: number;
  name: string;
  type: AccountType;
  display_name: string;
}

export interface Transaction {
  id: string;
  date: string; // YYYY-MM-DD
  description: string;
  amount: number;
  type: TxnType;
  balance: number | null;
  account_type: AccountType;
  account_name: string;
  reference_id: string | null;
  raw_text: string | null;
  vpa: string | null;
  merchant_name: string | null;
  category: string | null;
  subcategory: string | null;
  sub_subcategory: string | null;
  is_refund: boolean;
  refund_category: string | null;
  is_internal_transfer: boolean;
  is_credit_card_payment: boolean;
  is_emi: boolean;
  linked_transaction_id: string | null;
  emi_id: number | null;
  txn_mode: string | null;
  txn_time: string | null;
  categorization_source: CategorizationSource | null;
  categorized_by_rule_id: number | null;
  categorized_by_rule_name: string | null;
  source_file: string | null;
}

export interface TransactionListResp {
  transactions: Transaction[];
  total: number;
}

export interface CategorizationRule {
  id: number;
  rule_type: RuleType;
  rule_value: string;
  category: string;
  subcategory: string | null;
  sub_subcategory: string | null;
  name: string | null;
  description: string | null;
  enabled: boolean;
  is_system: boolean;
  priority: number;
  conditions: RuleConditions | null;
  created_at: string;
  updated_at: string;
}

// JSON-shape of CategorizationRule.conditions_json for heuristic rules.
// All fields optional and AND-combined; see backend rule_engine.py for
// the canonical evaluator.
export interface RuleConditions {
  type?: TxnType;
  txn_mode?: string | string[];
  account_type?: AccountType;
  amount?: { min?: number; max?: number };
  day_of_week?: string[]; // 'mon' | 'tue' | ... lowercase 3-letter
  time_of_day?: { start?: string; end?: string; strict?: boolean };
  description_contains?: string;
  vpa_contains?: string;
  merchant_contains?: string;
}

export interface RunEngineResult {
  scanned: number;
  matched: number;
  cleared?: number;
  by_source: Record<string, number>;
}

export interface EMIPlan {
  id: number;
  original_transaction_id: string;
  total_amount: number;
  tenure_months: number;
  monthly_amount: number;
  start_date: string;
  note: string | null;
}

export interface EMIInstalment {
  period: string;
  amount: number;
  emi_id: number;
  original_transaction_id: string;
}

export interface EMIWithSchedule {
  plan: EMIPlan;
  schedule: EMIInstalment[];
}

export interface UploadResult {
  filename: string;
  bank: string | null;
  account_name: string | null;
  pages_parsed: number;
  parsed_count: number;
  new_count: number;
  duplicate_count: number;
  cc_payments_tagged: number;
  rules_applied: number;
  income_autotagged: number;
  skipped_already_uploaded: boolean;
  errors: string[];
  warnings: string[];
}

export interface UploadResp {
  results: UploadResult[];
}

export interface UploadHistoryRow {
  id: number;
  filename: string;
  bank: string;
  txn_count: number;
  new_txn_count: number;
  pages_parsed: number;
  uploaded_at: string;
  notes: string | null;
}

export interface HeadlineMetrics {
  total_txns: number;
  total_spend: number;
  total_income: number;
  net: number;
  savings_rate_pct: number;
  spend_excluding_emi: number;
  spend_from_emi: number;
  internal_transfers: number;
  credit_card_payments: number;
  emi_transactions: number;
}

export interface MonthlyRow {
  period: string;
  spend: number;
  income: number;
  net: number;
}

export interface CategoryRow {
  category: string;
  amount: number;
  txn_count: number;
}

export interface BalancePoint {
  date: string;
  account_name: string;
  balance: number;
}

export interface NetWorthPoint {
  date: string;
  net_worth: number;
}

export interface CounterpartyRow {
  counterparty: string;
  amount: number;
  txn_count: number;
}

export interface CategorizationProgress {
  total_transactions: number;
  uncategorized_txns: number;
  uncategorized_vpas: number;
  transactions_no_vpa: number;
}

export interface CounterpartyGroup {
  key: string;
  label: string;
  kind: "vpa" | "merchant" | "unmatched";
  txn_count: number;
  total_amount: number;
  total_debit: number;
  total_credit: number;
  net_amount: number;
  uncategorized_count: number;
  has_category: boolean;
  last_date: string | null;
}

export type CounterpartySortKey =
  | "txn_count"
  | "total_debit"
  | "total_credit"
  | "net_amount"
  | "uncategorized_count"
  | "total_amount"
  | "label"
  | "last_date";

/** Filter counterparties or drill-down transactions by category tag state. */
export type TagStatusFilter = "all" | "tagged" | "untagged";

export type TransactionSortKey = "date" | "amount" | "description" | "category" | "account";

// ---------- New v3 types (advanced linking + reconciliation) ----------

export interface CounterpartySummary {
  label: string;
  kind: "vpa" | "merchant";
  total_credit: number;
  total_debit: number;
  net: number;
  transaction_count: number;
  first_date: string | null;
  last_date: string | null;
}

export interface TransferCandidate {
  id: string;
  date: string;
  description: string;
  amount: number;
  type: TxnType;
  account_name: string;
  amount_diff: number;
  day_diff: number;
}

export interface CCPaymentCandidate {
  cc_account_name: string;
  billing_month: string;
  total_amount: number;
}

export interface CCBillLink {
  id: number;
  savings_txn_id: string;
  cc_account_name: string;
  billing_month: string;
  total_amount: number;
}

export interface TransactionDetail {
  transaction: Transaction;
  linked_transaction: Transaction | null;
  cc_bill_link: CCBillLink | null;
}

export interface CCReconciliationRow {
  cc_account_name: string;
  billing_month: string;
  spend: number;
  paid: number;
  difference: number;
  txn_count: number;
  paid_known: boolean;
}

// ---------- Category taxonomy (v3) ----------

export type CategoryKind = "expense" | "income";

export interface CategoryNode {
  id: number;
  name: string;
  level: 1 | 2 | 3;
  kind: CategoryKind;
  archived: boolean;
  sort_order: number;
  children: CategoryNode[];
}

export interface Taxonomy {
  expense: CategoryNode[];
  income: CategoryNode[];
}

// ---------- Analytics v3 ----------

export interface IncomeBreakdownRow {
  category: string;
  subcategory: string | null;
  amount: number;
  txn_count: number;
}

export interface MonthlyCategoryCell {
  period: string;
  category: string;
  amount: number;
}

// Rich income dashboard payload (GET /api/analytics/income-detail).
export interface IncomeDetailRow {
  subcategory: string;
  amount: number;
  txn_count: number;
}
export interface RefundDetailRow {
  category: string;
  amount: number;
  txn_count: number;
}
export interface IncomeMonthlyPoint {
  period: string;
  subcategory: string;
  amount: number;
}
export interface IncomeDetail {
  total_income: number;
  total_refunds: number;
  by_subcategory: IncomeDetailRow[];
  refunds_by_category: RefundDetailRow[];
  monthly_trend: IncomeMonthlyPoint[];
}

export interface TransactionFilters {
  account_name?: string;
  account_type?: AccountType;
  type?: TxnType;
  category?: string;
  search?: string;
  date_from?: string;
  date_to?: string;
  is_internal?: boolean;
  is_cc_payment?: boolean;
  is_emi?: boolean;
  uncategorized?: boolean;
  tag_status?: TagStatusFilter;
  vpa?: string;
  merchant_name?: string;
  sort_by?: TransactionSortKey;
  sort_dir?: "asc" | "desc";
  limit?: number;
  offset?: number;
}
