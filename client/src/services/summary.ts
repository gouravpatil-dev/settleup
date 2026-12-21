import { listGroups } from "./groups";
import { getGroupBalances } from "./balances";
import type { Group } from "../types";

export interface GroupWithMyBalance {
  group: Group;
  /** The current user's net balance in this group, or undefined if it couldn't be loaded. */
  myBalance?: number;
}

/**
 * Groups plus the signed-in user's balance in each, for the Dashboard
 * and Groups pages. One failed balance call doesn't sink the page: that
 * group just shows without a balance.
 */
export async function listGroupsWithMyBalance(userId: string): Promise<GroupWithMyBalance[]> {
  const { groups } = await listGroups();
  const results = await Promise.allSettled(groups.map((g) => getGroupBalances(g.id)));
  return groups.map((group, i) => {
    const r = results[i];
    const mine =
      r.status === "fulfilled" ? r.value.balances.find((b) => b.userId === userId) : undefined;
    return { group, myBalance: r.status === "fulfilled" ? (mine?.balance ?? 0) : undefined };
  });
}
