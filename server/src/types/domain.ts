export interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  created_at: string;
  updated_at: string;
}

/** User shape safe to send to clients — never includes password_hash. */
export interface PublicUser {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

export interface SessionRow {
  id: string;
  user_id: string;
  expires_at: string;
  created_at: string;
}

export interface GroupInviteRow {
  group_id: string;
  token: string;
  created_by: string;
  expires_at: string;
  created_at: string;
}

/** What the group owner sees. */
export interface PublicInvite {
  token: string;
  expiresAt: string;
}

/** What anyone holding the link sees, logged in or not. */
export interface InvitePreview {
  groupName: string;
  invitedBy: string;
  memberCount: number;
  expiresAt: string;
}

export type GroupRole = "owner" | "member";

export interface GroupRow {
  id: string;
  name: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

/** Group shape safe to send to clients — camelCase, matches every other public DTO. */
export interface PublicGroup {
  id: string;
  name: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface GroupMemberRow {
  id: string;
  group_id: string;
  user_id: string;
  role: GroupRole;
  joined_at: string;
}

export interface GroupMemberWithUser {
  id: string;
  groupId: string;
  userId: string;
  role: GroupRole;
  joinedAt: string;
  name: string;
  email: string;
}

export type SplitType = "equal" | "exact" | "percentage" | "shares";

export interface ExpenseRow {
  id: string;
  group_id: string;
  description: string;
  amount: number;
  currency: string;
  paid_by: string;
  split_type: SplitType;
  expense_date: string;
  category: string | null;
  notes: string | null;
  recurring_id: string | null;
  /** NULL for ordinary expenses added before Phase 16. */
  created_by: string | null;
  /** The scheduled day this was created for; stays put when the date is edited. */
  occurrence_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExpenseParticipantRow {
  id: string;
  expense_id: string;
  user_id: string;
  share_amount: number;
  percentage: number | null;
  shares: number | null;
}

export interface PublicExpense {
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
  /** Set when this expense was created by a recurring schedule. */
  recurringId: string | null;
  /** Metadata only; the file itself is fetched from the receipt endpoint. */
  receipt: PublicReceiptInfo | null;
  /** Who added it; null for expenses from before this was recorded. */
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  participants: Array<{
    userId: string;
    amount: number;
    percentage: number | null;
    shares: number | null;
  }>;
}

export type ReceiptMimeType = "image/jpeg" | "image/png" | "image/webp" | "application/pdf";

export interface ReceiptMetaRow {
  expense_id: string;
  mime_type: ReceiptMimeType;
  size_bytes: number;
  uploaded_by: string;
  uploaded_at: string;
}

export interface PublicReceiptInfo {
  mimeType: ReceiptMimeType;
  size: number;
  uploadedBy: string;
  uploadedAt: string;
}

export type RecurringFrequency = "weekly" | "monthly" | "yearly";

export interface RecurringExpenseRow {
  id: string;
  group_id: string;
  description: string;
  amount: number;
  currency: string;
  paid_by: string;
  split_type: SplitType;
  participants_json: string;
  category: string | null;
  notes: string | null;
  frequency: RecurringFrequency;
  interval_count: number;
  start_date: string;
  end_date: string | null;
  occurrences_generated: number;
  next_date: string | null;
  active: 0 | 1;
  paused_reason: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface PublicRecurringExpense {
  id: string;
  groupId: string;
  description: string;
  amount: number;
  currency: string;
  paidBy: string;
  splitType: SplitType;
  participants: Array<{
    userId: string;
    amount?: number;
    percentage?: number;
    shares?: number;
  }>;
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
  /** Why the server paused it, e.g. someone in the split left the group. */
  pausedReason: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface SettlementRow {
  id: string;
  group_id: string;
  from_user_id: string;
  to_user_id: string;
  amount: number;
  settled_date: string;
  note: string | null;
  recorded_by: string;
  created_at: string;
}

export interface PublicSettlement {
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

export interface PaymentRuleRow {
  id: string;
  group_id: string;
  user_a: string;
  user_b: string;
  created_by: string;
  created_at: string;
}

/** Phase 14: these two shouldn't pay each other, in either direction. */
export interface PublicPaymentRule {
  id: string;
  groupId: string;
  people: [{ userId: string; name: string }, { userId: string; name: string }];
  createdBy: string;
  createdAt: string;
}

/** Attached to req.user by requireAuth. */
export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}
