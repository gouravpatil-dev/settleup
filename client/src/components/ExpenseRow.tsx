import { Link } from "react-router-dom";
import { Avatar } from "./Avatar";
import { formatCurrency } from "../utils/currency";
import { formatDate } from "../utils/date";
import type { Expense } from "../types";

interface Props {
  expense: Expense;
  /** The payer's name, or undefined if they've left the group. */
  payer: string | undefined;
  showCategory?: boolean;
}

/** One expense in a list, linking to its page. */
export function ExpenseRow({ expense, payer = "Former member", showCategory = false }: Props) {
  return (
    <li>
      <Link to={`/groups/${expense.groupId}/expenses/${expense.id}`} className="list-item">
        <Avatar name={payer} seed={expense.paidBy} size="sm" />
        <span className="list-item-main">
          <span className="list-item-title">
            {expense.description}
            {expense.recurringId && (
              <span className="expense-flag" title="Repeats automatically" aria-label="Recurring">
                🔁
              </span>
            )}
            {expense.receipt && (
              <span className="expense-flag" title="Has a receipt" aria-label="Has a receipt">
                📎
              </span>
            )}
          </span>
          <span className="list-item-sub">
            {payer} paid · {formatDate(expense.date)}
            {showCategory && expense.category && ` · ${expense.category}`}
          </span>
        </span>
        <span className="list-item-end amount">{formatCurrency(expense.amount)}</span>
      </Link>
    </li>
  );
}
