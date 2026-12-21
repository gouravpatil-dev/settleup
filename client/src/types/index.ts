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
  createdAt: string;
  updatedAt: string;
  participants: ExpenseParticipant[];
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

export interface SettlementExplanation {
  rawObligationCount: number;
  optimizedTransactionCount: number;
  netBalances: MemberBalance[];
  creditors: MemberBalance[];
  debtors: MemberBalance[];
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
}
