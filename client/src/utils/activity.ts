import type { GroupActivityEvent } from "../types";
import { formatCurrency } from "./currency";

/**
 * One line describing a live event, for a toast. Written from the
 * reader's point of view: "Alice added Dinner (₹1,200) in Goa trip",
 * "Alice removed you from Goa trip".
 */
export function describeActivity(event: GroupActivityEvent, myId: string | undefined): string {
  const who = event.actor.name;
  const where = event.groupName;
  const isMe = (userId: string | undefined) => userId !== undefined && userId === myId;

  switch (event.type) {
    case "expense.created": {
      const e = event.expense;
      return e
        ? `${who} added “${e.description}” (${formatCurrency(e.amount)}) in ${where}`
        : `${who} added an expense in ${where}`;
    }
    case "expense.updated":
      return `${who} edited “${event.expense?.description ?? "an expense"}” in ${where}`;
    case "expense.deleted": {
      const e = event.expense;
      return e
        ? `${who} deleted “${e.description}” (${formatCurrency(e.amount)}) in ${where}`
        : `${who} deleted an expense in ${where}`;
    }
    case "settlement.recorded": {
      const s = event.settlement;
      return s
        ? `${who} recorded ${s.fromName} paying ${s.toName} ${formatCurrency(s.amount)} in ${where}`
        : `${who} recorded a payment in ${where}`;
    }
    case "settlement.deleted": {
      const s = event.settlement;
      return s
        ? `${who} undid ${s.fromName}’s ${formatCurrency(s.amount)} payment to ${s.toName} in ${where}`
        : `${who} undid a payment in ${where}`;
    }
    case "member.added":
      return isMe(event.member?.userId)
        ? `${who} added you to ${where}`
        : `${who} added ${event.member?.name ?? "someone"} to ${where}`;
    case "member.removed":
      return isMe(event.member?.userId)
        ? `${who} removed you from ${where}`
        : `${who} removed ${event.member?.name ?? "someone"} from ${where}`;
    case "member.joined":
      return `${who} joined ${where} with the invite link`;
    case "group.renamed":
      return `${who} renamed a group to ${where}`;
    case "group.deleted":
      return `${who} deleted ${where}`;
    case "receipt.added":
      return `${who} added a receipt to “${event.expense?.description ?? "an expense"}” in ${where}`;
    case "receipt.removed":
      return `${who} removed the receipt from “${event.expense?.description ?? "an expense"}” in ${where}`;
    case "recurring.created": {
      const r = event.recurring;
      return r
        ? `${who} set up “${r.description}” (${formatCurrency(r.amount)}) to repeat in ${where}`
        : `${who} set up a recurring expense in ${where}`;
    }
    case "recurring.updated":
      return `${who} changed the recurring expense “${event.recurring?.description ?? ""}” in ${where}`;
    case "recurring.deleted":
      return `${who} stopped the recurring expense “${event.recurring?.description ?? ""}” in ${where}`;
    case "recurring.generated": {
      const r = event.recurring;
      return r
        ? `${r.count ?? "Some"} “${r.description}” expenses fell due in ${where}`
        : `Recurring expenses fell due in ${where}`;
    }
    case "rule.added":
    case "rule.removed": {
      const pair = event.rule?.names.join(" and ") ?? "two people";
      return event.type === "rule.added"
        ? `${who} added a rule in ${where}: ${pair} shouldn’t pay each other`
        : `${who} removed the rule between ${pair} in ${where}`;
    }
    default:
      return `${where} was updated`;
  }
}

/** True when this event means the reader can no longer see the group. */
export function lostAccess(event: GroupActivityEvent, myId: string | undefined): boolean {
  if (event.type === "group.deleted") return true;
  return event.type === "member.removed" && myId !== undefined && event.member?.userId === myId;
}
