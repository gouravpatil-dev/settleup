import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AlgorithmVisualizer } from "./AlgorithmVisualizer";
import { mockApi, bodyOf } from "../test/mockApi";

beforeEach(() => {
  vi.unstubAllGlobals();
});

function renderPage() {
  return render(
    <MemoryRouter>
      <AlgorithmVisualizer />
    </MemoryRouter>
  );
}

const specResult = {
  balances: [
    { id: "A", balance: 500 },
    { id: "B", balance: 100 },
    { id: "C", balance: -300 },
    { id: "D", balance: -300 },
  ],
  creditors: [
    { id: "A", balance: 500 },
    { id: "B", balance: 100 },
  ],
  debtors: [
    { id: "C", balance: -300 },
    { id: "D", balance: -300 },
  ],
  transactions: [
    { from: "C", to: "A", amount: 300 },
    { from: "D", to: "A", amount: 200 },
    { from: "D", to: "B", amount: 100 },
  ],
  steps: [
    { step: 1, from: "C", to: "A", amount: 300, creditorRemainingBefore: 500, creditorRemainingAfter: 200, debtorRemainingBefore: 300, debtorRemainingAfter: 0 },
    { step: 2, from: "D", to: "A", amount: 200, creditorRemainingBefore: 200, creditorRemainingAfter: 0, debtorRemainingBefore: 300, debtorRemainingAfter: 100 },
    { step: 3, from: "D", to: "B", amount: 100, creditorRemainingBefore: 100, creditorRemainingAfter: 0, debtorRemainingBefore: 100, debtorRemainingAfter: 0 },
  ],
  best: {
    transactions: [
      { from: "C", to: "A", amount: 300 },
      { from: "D", to: "A", amount: 200 },
      { from: "D", to: "B", amount: 100 },
    ],
    method: "greedy",
    isMinimal: true,
    greedyTransactionCount: 3,
    groups: [["C", "A", "D", "B"]],
  },
};

const runButton = () => screen.getByRole("button", { name: "Run optimizer" });
const balanceInput = (n: number) => screen.getByLabelText(`Person ${n} balance`);
const nameInput = (n: number) => screen.getByLabelText(`Person ${n} name`);

describe("AlgorithmVisualizer", () => {
  it("starts with the spec example filled in and ready to run", () => {
    renderPage();
    expect(nameInput(1)).toHaveValue("A");
    expect(balanceInput(1)).toHaveValue("500");
    expect(balanceInput(4)).toHaveValue("-300");
    expect(screen.getByText(/Balances add up to ₹0. Ready to run./)).toBeInTheDocument();
    expect(runButton()).toBeEnabled();
  });

  it("blocks running when balances don't sum to zero, and says by how much", () => {
    renderPage();
    fireEvent.change(balanceInput(1), { target: { value: "600" } });
    expect(screen.getByText(/they add up to \+₹100/)).toBeInTheDocument();
    expect(runButton()).toBeDisabled();
  });

  it("rejects decimal balances instead of silently truncating them (whole-number fix)", () => {
    renderPage();
    // 500 -> 499.5 and -300 -> -299.5 would sum to zero if truncated by parseInt.
    fireEvent.change(balanceInput(1), { target: { value: "499.5" } });
    fireEvent.change(balanceInput(3), { target: { value: "-299.5" } });
    expect(screen.getByText(/Balances must be whole rupees/)).toBeInTheDocument();
    expect(balanceInput(1)).toHaveAttribute("aria-invalid", "true");
    expect(runButton()).toBeDisabled();
  });

  it("blocks duplicate names (case-insensitive) and empty names", () => {
    renderPage();
    fireEvent.change(nameInput(2), { target: { value: "a" } });
    expect(screen.getByText("• Names must be unique.")).toBeInTheDocument();
    expect(runButton()).toBeDisabled();

    fireEvent.change(nameInput(2), { target: { value: "" } });
    expect(screen.getByText("• Every person needs a name.")).toBeInTheDocument();
    expect(runButton()).toBeDisabled();
  });

  it("adds a person pre-filled to keep the total at zero, and removes people", () => {
    renderPage();
    fireEvent.change(balanceInput(1), { target: { value: "650" } }); // total now +150
    fireEvent.click(screen.getByRole("button", { name: "+ Add person" }));
    expect(balanceInput(5)).toHaveValue("-150");

    fireEvent.click(screen.getByRole("button", { name: "Remove person 5" }));
    expect(screen.queryByLabelText("Person 5 balance")).not.toBeInTheDocument();
  });

  it("never lets the list drop below two people", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Remove person 4" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove person 3" }));
    expect(screen.getByRole("button", { name: "Remove person 2" })).toBeDisabled();
  });

  it("runs the optimizer and renders every section from the response", async () => {
    const fetchMock = mockApi({ "POST /algorithm/optimize": { body: specResult } });
    renderPage();
    fireEvent.click(runButton());

    expect(await screen.findByRole("heading", { name: /2. Creditors & debtors/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /3. Matching decisions/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /4. Greedy result/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /5. Can it be done in fewer/ })).toBeInTheDocument();

    // Exactly what the page sends to the live endpoint.
    expect(bodyOf(fetchMock, "POST", "/algorithm/optimize")).toEqual({
      balances: [
        { id: "A", balance: 500 },
        { id: "B", balance: 100 },
        { id: "C", balance: -300 },
        { id: "D", balance: -300 },
      ],
    });

    const finalList = screen.getByRole("list", { name: "Greedy transactions" });
    const items = within(finalList).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent(/C\s*→.*A\s*₹300$/);
    expect(items[2]).toHaveTextContent(/D\s*→.*B\s*₹100$/);

    expect(screen.getByText(/A: owed ₹500 → ₹200/)).toBeInTheDocument();
  });

  it("clears the old result as soon as the inputs change", async () => {
    mockApi({ "POST /algorithm/optimize": { body: specResult } });
    renderPage();
    fireEvent.click(runButton());
    await screen.findByRole("heading", { name: /4. Greedy result/ });

    fireEvent.change(nameInput(1), { target: { value: "Asha" } });
    expect(screen.queryByRole("heading", { name: /4. Greedy result/ })).not.toBeInTheDocument();
  });

  it("says greedy is already the best when the exact solver can't beat it", async () => {
    mockApi({ "POST /algorithm/optimize": { body: specResult } });
    renderPage();
    fireEvent.click(runButton());
    expect(await screen.findByText(/3 transactions are already the fewest possible/)).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Exact transactions" })).not.toBeInTheDocument();
  });

  it("shows the exact plan and its separate sets when it beats greedy", async () => {
    const best = {
      transactions: [
        { from: "Kabir", to: "Asha", amount: 300 },
        { from: "Tara", to: "Asha", amount: 300 },
        { from: "Meera", to: "Ravi", amount: 400 },
        { from: "Om", to: "Ravi", amount: 100 },
      ],
      method: "exact",
      isMinimal: true,
      greedyTransactionCount: 5,
      groups: [["Kabir", "Asha", "Tara"], ["Meera", "Ravi", "Om"]],
    };
    mockApi({ "POST /algorithm/optimize": { body: { ...specResult, best } } });
    renderPage();
    fireEvent.click(runButton());

    const sets = await screen.findByRole("list", { name: "Sets that settle among themselves" });
    expect(within(sets).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Kabir, Asha, Tara",
      "Meera, Ravi, Om",
    ]);
    expect(within(screen.getByRole("list", { name: "Exact transactions" })).getAllByRole("listitem")).toHaveLength(4);
    expect(screen.getByText("the fewest possible")).toBeInTheDocument();
  });

  it("doesn't claim a minimum the server couldn't prove", async () => {
    const best = { ...specResult.best, isMinimal: false };
    mockApi({ "POST /algorithm/optimize": { body: { ...specResult, best } } });
    renderPage();
    fireEvent.click(runButton());
    expect(await screen.findByText(/too many people here to check every combination/)).toBeInTheDocument();
    expect(screen.queryByText(/fewest possible/)).not.toBeInTheDocument();
  });

  it("shows the server's message when a run fails", async () => {
    mockApi({
      "POST /algorithm/optimize": { status: 400, body: { error: { message: "At most 30 people for this demo" } } },
    });
    renderPage();
    fireEvent.click(runButton());
    expect(await screen.findByText("At most 30 people for this demo")).toBeInTheDocument();
  });

  it("loads a different example in one click", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Goa trip" }));
    expect(nameInput(1)).toHaveValue("Asha");
    expect(runButton()).toBeEnabled();
  });
});
