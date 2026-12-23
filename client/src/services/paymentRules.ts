import { apiFetch } from "./api";
import type { PaymentRule } from "../types";

export function listPaymentRules(groupId: string): Promise<{ rules: PaymentRule[] }> {
  return apiFetch(`/groups/${groupId}/payment-rules`);
}

export function addPaymentRule(
  groupId: string,
  userIds: [string, string]
): Promise<{ rule: PaymentRule }> {
  return apiFetch(`/groups/${groupId}/payment-rules`, {
    method: "POST",
    body: JSON.stringify({ userIds }),
  });
}

export function deletePaymentRule(groupId: string, ruleId: string): Promise<void> {
  return apiFetch(`/groups/${groupId}/payment-rules/${ruleId}`, { method: "DELETE" });
}
