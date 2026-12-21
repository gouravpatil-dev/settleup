import { apiFetch } from "./api";
import type { GroupAnalytics } from "../types";

export function getGroupAnalytics(groupId: string): Promise<{ analytics: GroupAnalytics }> {
  return apiFetch(`/groups/${groupId}/analytics`);
}
