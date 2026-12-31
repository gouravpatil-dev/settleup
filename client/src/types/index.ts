export interface User {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

export interface Group {
  id: string;
  name: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

/** A group's invite link, as its owner sees it. */
export interface Invite {
  token: string;
  expiresAt: string;
}

/** What someone who opens an invite link sees. */
export interface InvitePreview {
  groupName: string;
  invitedBy: string;
  memberCount: number;
  expiresAt: string;
}

export type GroupRole = "owner" | "member";

export interface GroupMember {
  id: string;
  groupId: string;
  userId: string;
  role: GroupRole;
  joinedAt: string;
  name: string;
  email: string;
}

export type SplitType = "equal" | "exact" | "percentage" | "shares";

export interface ExpenseParticipant {
  userId: string;
  amount: number;
  percentage: number | null;
  shares: number | null;
}

export interface Expense {
  id: string;
  groupId: string;
  description: string;
  amount: number;
  currency: string;
  paidBy: string;
  splitType: SplitType;
  date: string;
  category: string | null;
  notes: string | null;
  /** Set when a recurring schedule created this expense (Phase 12). */
  recurringId: string | null;
  /** Receipt metadata; the file itself comes from the receipt endpoint. */
  receipt: ReceiptInfo | null;
  /** Who added it; null for expenses from before this was recorded. */
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  participants: ExpenseParticipant[];
}

// ---------- Phase 12: receipts and recurring expenses ----------

export type ReceiptMimeType = "image/jpeg" | "image/png" | "image/webp" | "application/pdf";

export interface ReceiptInfo {
  mimeType: ReceiptMimeType;
  size: number;
  uploadedBy: string;
  uploadedAt: string;
}

export type RecurringFrequency = "weekly" | "monthly" | "yearly";

export interface RecurringExpense {
  id: string;
  groupId: string;
  description: string;
  amount: number;
  currency: string;
  paidBy: string;
  splitType: SplitType;
  participants: Array<{ userId: string; amount?: number; percentage?: number; shares?: number }>;
  category: string | null;
  notes: string | null;
  frequency: RecurringFrequency;
  interval: number;
  startDate: string;
  endDate: string | null;
  occurrencesGenerated: number;
  /** null once the schedule has passed its end date. */
  nextDate: string | null;
  active: boolean;
  pausedReason: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface MemberBalance {
  userId: string;
  balance: number;
  name: string | null;
  email: string | null;
}

export interface SettlementTransaction {
  from: string;
  to: string;
  amount: number;
  fromName: string | null;
  toName: string | null;
  /** True when these two shouldn't pay each other, but there's no other way to settle. */
  breaksRule: boolean;
}

/** Which plan the server picked, and what it knows about it. */
export interface PlanQuality {
  method: "greedy" | "exact";
  /** True when no plan with fewer payments can exist. */
  isMinimal: boolean;
  greedyTransactionCount: number;
}

/** Phase 14: how the group's payment rules affected its plan. */
export interface RuleEffect {
  changedByRules: boolean;
  /** Payments needed if there were no rules. */
  unrestrictedTransactionCount: number;
}

/** These two shouldn't pay each other, in either direction. */
export interface PaymentRule {
  id: string;
  groupId: string;
  people: [{ userId: string; name: string }, { userId: string; name: string }];
  createdBy: string;
  createdAt: string;
}

export interface SettlementPlan extends PlanQuality, RuleEffect {
  transactions: SettlementTransaction[];
}

export interface Settlement {
  id: string;
  groupId: string;
  fromUserId: string;
  toUserId: string;
  amount: number;
  date: string;
  note: string | null;
  recordedBy: string;
  createdAt: string;
  fromName: string | null;
  toName: string | null;
}

export interface SettlementExplanationStep extends SettlementTransaction {
  step: number;
  creditorRemainingBefore: number;
  creditorRemainingAfter: number;
  debtorRemainingBefore: number;
  debtorRemainingAfter: number;
}

export interface SettlementExplanation extends PlanQuality, RuleEffect {
  rawObligationCount: number;
  optimizedTransactionCount: number;
  netBalances: MemberBalance[];
  creditors: MemberBalance[];
  debtors: MemberBalance[];
  groups: Array<Array<{ userId: string; name: string | null }>>;
  steps: SettlementExplanationStep[];
}

export interface AlgorithmDemoStep {
  from: string;
  to: string;
  amount: number;
  step: number;
  creditorRemainingBefore: number;
  creditorRemainingAfter: number;
  debtorRemainingBefore: number;
  debtorRemainingAfter: number;
}

export interface AlgorithmDemoResult {
  balances: Array<{ id: string; balance: number }>;
  creditors: Array<{ id: string; balance: number }>;
  debtors: Array<{ id: string; balance: number }>;
  transactions: Array<{ from: string; to: string; amount: number }>;
  steps: AlgorithmDemoStep[];
  /** The best plan the server can find. The fields above are always greedy's. */
  best: PlanQuality & {
    transactions: Array<{ from: string; to: string; amount: number }>;
    groups: string[][];
  };
}

// ---------- Phase 18: speed comparison ----------

export interface BenchmarkRow {
  people: number;
  greedyMicros: number;
  exactMicros: number;
  /** null for groups too big for the search that follows payment rules. */
  rulesMicros: number | null;
  greedyPayments: number;
  exactPayments: number;
}

export interface AlgorithmBenchmark {
  groupsPerSize: number;
  rows: BenchmarkRow[];
}

// ---------- Phase 10: analytics ----------

export interface AnalyticsTotals {
  totalSpent: number;
  expenseCount: number;
  averageExpense: number;
  largestExpense: { id: string; description: string; amount: number; date: string } | null;
  firstExpenseDate: string | null;
  lastExpenseDate: string | null;
  totalSettled: number;
  settlementCount: number;
  outstanding: number;
}

export interface MonthlySpend {
  /** YYYY-MM */
  month: string;
  total: number;
  count: number;
}

export interface CategorySpend {
  category: string;
  total: number;
  count: number;
}

export interface MemberSpend {
  userId: string;
  name: string | null;
  isMember: boolean;
  paid: number;
  share: number;
  settledOut: number;
  settledIn: number;
  balance: number;
}

export interface GroupAnalytics {
  currency: string;
  totals: AnalyticsTotals;
  byMonth: MonthlySpend[];
  byCategory: CategorySpend[];
  byMember: MemberSpend[];
}

/** Phase 11: a live notification that something changed in a group. */
export type GroupActivityType =
  | "expense.created"
  | "settlement.recorded"
  | "settlement.deleted"
  | "member.added"
  | "member.removed"
  | "member.joined"
  | "member.left"
  | "group.renamed"
  | "group.deleted"
  | "receipt.added"
  | "receipt.removed"
  | "recurring.created"
  | "recurring.updated"
  | "recurring.deleted"
  | "recurring.generated"
  | "rule.added"
  | "rule.removed"
  | "expense.updated"
  | "expense.deleted";

export interface GroupActivityEvent {
  id: string;
  type: GroupActivityType;
  groupId: string;
  groupName: string;
  actor: { id: string; name: string };
  at: string;
  expense?: { id: string; description: string; amount: number; currency: string };
  /** expense.updated: the old values of whichever of these the edit changed. */
  before?: { description?: string; amount?: number };
  settlement?: { id: string; fromName: string; toName: string; amount: number };
  member?: { userId: string; name: string };
  recurring?: { id: string; description: string; amount: number; count?: number };
  rule?: { id: string; names: [string, string] };
  /** group.renamed: what the group was called before. */
  previousName?: string;
}
