import type { GroupActivityEvent } from "../types";
import { formatCurrency } from "./currency";

/**
 * One line describing a live event, for a toast. Written from the
 * reader's point of view: "Alice added Dinner (₹1,200) in Goa trip",
 * "Alice removed you from Goa trip".
 *
 * `onGroupPage` leaves the group's name out, for the activity page where
 * every line is about the same group.
 */
export function describeActivity(
  event: GroupActivityEvent,
  myId: string | undefined,
  { onGroupPage = false } = {}
): string {
  const isMe = (userId: string | undefined) => userId !== undefined && userId === myId;
  const who = onGroupPage && isMe(event.actor.id) ? "You" : event.actor.name;
  const where = event.groupName;
  const here = onGroupPage ? "the group" : where;
  const inWhere = onGroupPage ? "" : ` in ${where}`;

  switch (event.type) {
    case "expense.created": {
      const e = event.expense;
      return e
        ? `${who} added “${e.description}” (${formatCurrency(e.amount)})${inWhere}`
        : `${who} added an expense${inWhere}`;
    }
    case "expense.updated":
      return `${who} edited “${event.expense?.description ?? "an expense"}”${inWhere}`;
    case "expense.deleted": {
      const e = event.expense;
      return e
        ? `${who} deleted “${e.description}” (${formatCurrency(e.amount)})${inWhere}`
        : `${who} deleted an expense${inWhere}`;
    }
    case "settlement.recorded": {
      const s = event.settlement;
      return s
        ? `${who} recorded ${s.fromName} paying ${s.toName} ${formatCurrency(s.amount)}${inWhere}`
        : `${who} recorded a payment${inWhere}`;
    }
    case "settlement.deleted": {
      const s = event.settlement;
      return s
        ? `${who} undid ${s.fromName}’s ${formatCurrency(s.amount)} payment to ${s.toName}${inWhere}`
        : `${who} undid a payment${inWhere}`;
    }
    case "member.added":
      return isMe(event.member?.userId)
        ? `${who} added you to ${here}`
        : `${who} added ${event.member?.name ?? "someone"} to ${here}`;
    case "member.removed":
      return isMe(event.member?.userId)
        ? `${who} removed you from ${here}`
        : `${who} removed ${event.member?.name ?? "someone"} from ${here}`;
    case "member.joined":
      return `${who} joined ${here} with the invite link`;
    case "member.left":
      return `${who} left ${here}`;
    case "group.renamed":
      return event.previousName
        ? `${who} renamed “${event.previousName}” to “${where}”`
        : `${who} renamed a group to ${where}`;
    case "group.deleted":
      return `${who} deleted ${where}`;
    case "receipt.added":
      return `${who} added a receipt to “${event.expense?.description ?? "an expense"}”${inWhere}`;
    case "receipt.removed":
      return `${who} removed the receipt from “${event.expense?.description ?? "an expense"}”${inWhere}`;
    case "recurring.created": {
      const r = event.recurring;
      return r
        ? `${who} set up “${r.description}” (${formatCurrency(r.amount)}) to repeat${inWhere}`
        : `${who} set up a recurring expense${inWhere}`;
    }
    case "recurring.updated":
      return `${who} changed the recurring expense “${event.recurring?.description ?? ""}”${inWhere}`;
    case "recurring.deleted":
      return `${who} stopped the recurring expense “${event.recurring?.description ?? ""}”${inWhere}`;
    case "recurring.generated": {
      const r = event.recurring;
      return r
        ? `${r.count ?? "Some"} “${r.description}” expenses fell due${inWhere}`
        : `Recurring expenses fell due${inWhere}`;
    }
    case "rule.added":
    case "rule.removed": {
      const pair = event.rule?.names.join(" and ") ?? "two people";
      return event.type === "rule.added"
        ? `${who} added a rule${inWhere}: ${pair} shouldn’t pay each other`
        : `${who} removed the rule between ${pair}${inWhere}`;
    }
    default:
      return `${where} was updated`;
  }
}

/** For an edited expense, what the title or amount used to be. Null when neither changed. */
export function describeChange(event: GroupActivityEvent): string | null {
  const { before, expense } = event;
  if (!before || !expense) return null;
  const parts: string[] = [];
  if (before.description !== undefined) parts.push(`Was called “${before.description}”`);
  if (before.amount !== undefined) {
    parts.push(`${formatCurrency(before.amount)} → ${formatCurrency(expense.amount)}`);
  }
  return parts.join(" · ") || null;
}

/** True when this event means the reader can no longer see the group. */
export function lostAccess(event: GroupActivityEvent, myId: string | undefined): boolean {
  if (event.type === "group.deleted") return true;
  const gone = event.type === "member.removed" || event.type === "member.left";
  return gone && myId !== undefined && event.member?.userId === myId;
}
