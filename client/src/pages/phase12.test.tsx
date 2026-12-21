import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, waitFor, within } from "@testing-library/react";
import {
  mockApi,
  bodyOf,
  initOf,
  expenseFixture,
  alice,
  bob,
  carol,
  group,
  member,
} from "../test/mockApi";
import { renderAt } from "../test/renderAt";
import type { RecurringExpense } from "../types";

const members = [member(alice, "owner"), member(bob), member(carol)];

beforeEach(() => {
  vi.unstubAllGlobals();
  // jsdom has no blob URLs.
  URL.createObjectURL = vi.fn(() => "blob:receipt-1");
  URL.revokeObjectURL = vi.fn();
});

function recurringFixture(overrides: Partial<RecurringExpense> = {}): RecurringExpense {
  return {
    id: "r1",
    groupId: "g1",
    description: "Rent",
    amount: 3000000,
    currency: "INR",
    paidBy: alice.id,
    splitType: "equal",
    participants: [{ userId: alice.id }, { userId: bob.id }, { userId: carol.id }],
    category: "Rent",
    notes: null,
    frequency: "monthly",
    interval: 1,
    startDate: "2026-01-01",
    endDate: null,
    occurrencesGenerated: 3,
    nextDate: "2026-04-01",
    active: true,
    pausedReason: null,
    createdBy: alice.id,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
    ...overrides,
  };
}

describe("AddExpense: repeat and receipt", () => {
  function setup(me = bob) {
    return mockApi({
      "/auth/me": { body: { user: me } },
      "/groups/g1/members": { body: { members } },
      "POST /groups/g1/expenses": (init) => ({
        status: 201,
        body: { expense: expenseFixture({ id: "e9", ...JSON.parse(String(init?.body)) }) },
      }),
      "PUT /groups/g1/expenses/e9/receipt": { body: { expense: expenseFixture({ id: "e9" }) } },
      "POST /groups/g1/recurring": (init) => ({
        status: 201,
        body: {
          recurring: recurringFixture({ description: JSON.parse(String(init?.body)).description }),
          generated: [expenseFixture()],
        },
      }),
      "/groups/g1/recurring": { body: { recurring: [] } },
      "/groups/g1": { body: { group } },
      "/groups/g1/expenses": { body: { expenses: [] } },
      "/groups/g1/balances": { body: { balances: [] } },
    });
  }

  async function fillBasics() {
    fireEvent.change(await screen.findByPlaceholderText("e.g. Dinner at Toit"), {
      target: { value: "Wifi" },
    });
    fireEvent.change(screen.getByPlaceholderText("0.00"), { target: { value: "999" } });
  }

  it("saves a repeating expense as a schedule and opens the recurring page", async () => {
    const fetchMock = setup();
    renderAt("/groups/g1/expenses/new");
    await fillBasics();
    fireEvent.change(screen.getByLabelText(/^Repeat/), { target: { value: "quarterly" } });
    expect(screen.getByLabelText("First date")).toBeInTheDocument();
    // A schedule can't take a receipt; individual expenses can.
    expect(screen.queryByLabelText(/^Receipt \(optional\)/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^Ends \(optional\)/), { target: { value: "2030-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Save recurring expense" }));

    await waitFor(() => expect(bodyOf(fetchMock, "POST", "/groups/g1/recurring")).toBeDefined());
    const sent = bodyOf(fetchMock, "POST", "/groups/g1/recurring") as Record<string, unknown>;
    expect(sent).toMatchObject({
      description: "Wifi",
      amount: 99900,
      frequency: "monthly",
      interval: 3,
      endDate: "2030-01-01",
      splitType: "equal",
    });
    expect(sent.startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(sent).not.toHaveProperty("date");
    expect(bodyOf(fetchMock, "POST", "/groups/g1/expenses")).toBeUndefined();
    expect(await screen.findByText(/"Wifi" will repeat every 3 months \(1 added so far\)/)).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Recurring expenses" })).toBeInTheDocument();
  });

  it("pre-selects the repeat from the link (?repeat=monthly)", async () => {
    setup();
    renderAt("/groups/g1/expenses/new?repeat=monthly");
    expect(((await screen.findByLabelText(/^Repeat/)) as HTMLSelectElement).value).toBe("monthly");
  });

  it("won't save a schedule that ends before it starts", async () => {
    const fetchMock = setup();
    renderAt("/groups/g1/expenses/new");
    await fillBasics();
    fireEvent.change(screen.getByLabelText(/^Repeat/), { target: { value: "weekly" } });
    fireEvent.change(screen.getByLabelText("First date"), { target: { value: "2026-05-10" } });
    fireEvent.change(screen.getByLabelText(/^Ends \(optional\)/), { target: { value: "2026-05-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Save recurring expense" }));
    expect(await screen.findByText(/The end date can't be before the first date/)).toBeInTheDocument();
    expect(bodyOf(fetchMock, "POST", "/groups/g1/recurring")).toBeUndefined();
  });

  it("uploads the chosen receipt right after saving the expense", async () => {
    const fetchMock = setup();
    renderAt("/groups/g1/expenses/new");
    await fillBasics();
    const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "bill.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText(/^Receipt \(optional\)/), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: "Save expense" }));

    await waitFor(() => expect(initOf(fetchMock, "PUT", "/groups/g1/expenses/e9/receipt")).toBeDefined());
    const init = initOf(fetchMock, "PUT", "/groups/g1/expenses/e9/receipt")!;
    expect(init.body).toBe(file);
    expect((init.headers as Record<string, string>)["Content-Type"]).toBe("image/png");
    expect(await screen.findByText(/Added "Wifi"/)).toBeInTheDocument();
  });

  it("refuses a receipt over 2 MB before uploading anything", async () => {
    const fetchMock = setup();
    renderAt("/groups/g1/expenses/new");
    await fillBasics();
    const big = new File([new Uint8Array(2 * 1024 * 1024 + 1)], "huge.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText(/^Receipt \(optional\)/), { target: { files: [big] } });
    expect(screen.getByText("Receipts can be at most 2 MB")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save expense" }));
    expect(await screen.findByText(/Before saving: Receipts can be at most 2 MB/)).toBeInTheDocument();
    expect(bodyOf(fetchMock, "POST", "/groups/g1/expenses")).toBeUndefined();
  });

  it("keeps the expense if the receipt upload fails, and says so", async () => {
    const fetchMock = setup();
    renderAt("/groups/g1/expenses/new");
    await fillBasics();
    // Swap the receipt route for a failure.
    const original = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      String(url).endsWith("/receipt")
        ? Promise.resolve({
            ok: false,
            status: 415,
            json: async () => ({ error: { message: "Receipts must be a JPEG, PNG, WebP or PDF file" } }),
            headers: { get: () => null },
          })
        : original(url, init)
    );
    const file = new File(["%PDF-1.4"], "bill.pdf", { type: "application/pdf" });
    fireEvent.change(screen.getByLabelText(/^Receipt \(optional\)/), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: "Save expense" }));
    expect(
      await screen.findByText(/Expense saved, but the receipt didn't upload: Receipts must be a JPEG/)
    ).toBeInTheDocument();
  });
});

describe("ExpenseDetails: receipt", () => {
  function setup(opts: { me?: typeof alice; receiptBy?: string | null; recurring?: boolean } = {}) {
    const { me = alice, receiptBy = bob.id, recurring = false } = opts;
    const expense = expenseFixture({
      recurringId: recurring ? "r1" : null,
      receipt: receiptBy
        ? { mimeType: "image/png", size: 48213, uploadedBy: receiptBy, uploadedAt: "2026-03-02 10:00:00" }
        : null,
    });
    return mockApi({
      "/auth/me": { body: { user: me } },
      "/groups/g1/members": { body: { members } },
      "/groups/g1/expenses/e1": { body: { expense } },
      "/groups/g1/expenses/e1/receipt": {
        blob: new Blob(["png"], { type: "image/png" }),
        headers: { "Content-Disposition": 'inline; filename="receipt-dinner.png"' },
      },
      "PUT /groups/g1/expenses/e1/receipt": { body: { expense } },
      "DELETE /groups/g1/expenses/e1/receipt": { status: 204 },
    });
  }

  it("shows the receipt image with its details and a download link", async () => {
    setup();
    renderAt("/groups/g1/expenses/e1");
    const img = await screen.findByRole("img", { name: "Receipt for Dinner" });
    expect(img).toHaveAttribute("src", "blob:receipt-1");
    expect(screen.getByText(/Photo · 47 KB · added by Bob Shah on 2 Mar 2026/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Download" })).toHaveAttribute("download", "receipt-dinner.png");
  });

  it("lets the group owner remove someone else's receipt, after confirming", async () => {
    const fetchMock = setup({ me: alice });
    renderAt("/groups/g1/expenses/e1");
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove receipt" }));
    expect(await screen.findByText("Receipt removed")).toBeInTheDocument();
    expect(initOf(fetchMock, "DELETE", "/groups/g1/expenses/e1/receipt")).toBeDefined();
  });

  it("hides replace/remove from members who can't change it", async () => {
    setup({ me: carol });
    renderAt("/groups/g1/expenses/e1");
    await screen.findByRole("img", { name: "Receipt for Dinner" });
    expect(screen.queryByRole("button", { name: "Replace" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
  });

  it("lets anyone add the first receipt", async () => {
    const fetchMock = setup({ me: carol, receiptBy: null });
    renderAt("/groups/g1/expenses/e1");
    expect(await screen.findByText(/No receipt yet/)).toBeInTheDocument();
    const file = new File(["jpg"], "r.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("Receipt file"), { target: { files: [file] } });
    expect(await screen.findByText("Receipt added")).toBeInTheDocument();
    expect(initOf(fetchMock, "PUT", "/groups/g1/expenses/e1/receipt")?.body).toBe(file);
  });

  it("marks an expense created by a schedule", async () => {
    setup({ recurring: true, receiptBy: null });
    renderAt("/groups/g1/expenses/e1");
    expect(await screen.findByRole("link", { name: "🔁 Repeats" })).toHaveAttribute("href", "/groups/g1/recurring");
  });
});

describe("Recurring page", () => {
  function setup(recurring: RecurringExpense[], me = alice) {
    return mockApi({
      "/auth/me": { body: { user: me } },
      "/groups/g1": { body: { group } },
      "/groups/g1/members": { body: { members } },
      "/groups/g1/recurring": { body: { recurring } },
      "PATCH /groups/g1/recurring/r1": (init) => ({
        body: {
          recurring: recurringFixture({ active: JSON.parse(String(init?.body)).active, nextDate: "2026-05-01" }),
          generated: [],
        },
      }),
      "DELETE /groups/g1/recurring/r1": { status: 204 },
    });
  }

  it("lists schedules with their frequency, next date and status", async () => {
    setup([
      recurringFixture(),
      recurringFixture({
        id: "r2",
        description: "Gym",
        frequency: "weekly",
        interval: 2,
        active: false,
        pausedReason: "Paused automatically: someone in this split is no longer in the group.",
      }),
      recurringFixture({ id: "r3", description: "Course", nextDate: null, endDate: "2026-02-01" }),
    ]);
    renderAt("/groups/g1/recurring");
    expect(await screen.findAllByText(/Every month · Alice Rao pays · 3 people/)).toHaveLength(2);
    expect(screen.getByText(/Next: 1 Apr 2026/)).toBeInTheDocument();
    expect(screen.getByText(/Every 2 weeks/)).toBeInTheDocument();
    expect(screen.getByText("Paused")).toBeInTheDocument();
    expect(screen.getByText(/no longer in the group/)).toBeInTheDocument();
    expect(screen.getByText("Finished")).toBeInTheDocument();
    expect(screen.getByText(/Ended 1 Feb 2026/)).toBeInTheDocument();
  });

  it("pauses a schedule", async () => {
    const fetchMock = setup([recurringFixture()]);
    renderAt("/groups/g1/recurring");
    fireEvent.click(await screen.findByRole("button", { name: "Pause Rent" }));
    expect(await screen.findByText('Paused "Rent"')).toBeInTheDocument();
    expect(bodyOf(fetchMock, "PATCH", "/groups/g1/recurring/r1")).toEqual({ active: false });
  });

  it("asks before stopping a schedule", async () => {
    const fetchMock = setup([recurringFixture()]);
    renderAt("/groups/g1/recurring");
    fireEvent.click(await screen.findByRole("button", { name: "Stop Rent" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/ones it already added stay/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Stop repeating" }));
    expect(await screen.findByText('Stopped "Rent"')).toBeInTheDocument();
    expect(initOf(fetchMock, "DELETE", "/groups/g1/recurring/r1")).toBeDefined();
  });

  it("only shows controls to the creator or the owner", async () => {
    setup([recurringFixture()], carol);
    renderAt("/groups/g1/recurring");
    await screen.findByText(/Every month · Alice Rao pays/);
    expect(screen.queryByRole("button", { name: "Pause Rent" })).not.toBeInTheDocument();
  });

  it("explains itself when empty", async () => {
    setup([]);
    renderAt("/groups/g1/recurring");
    expect(await screen.findByText("Nothing repeats yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Set one up" })).toHaveAttribute(
      "href",
      "/groups/g1/expenses/new?repeat=monthly"
    );
  });
});

describe("GroupDetails: export and flags", () => {
  function setup() {
    return mockApi({
      "/auth/me": { body: { user: alice } },
      "/groups/g1": { body: { group } },
      "/groups/g1/members": { body: { members } },
      "/groups/g1/expenses": {
        body: {
          expenses: [
            expenseFixture({
              recurringId: "r1",
              receipt: { mimeType: "image/png", size: 10, uploadedBy: bob.id, uploadedAt: "2026-03-02" },
            }),
          ],
        },
      },
      "/groups/g1/balances": { body: { balances: [] } },
      "/groups/g1/export/expenses.csv": {
        blob: new Blob(["Date,Description\r\n"], { type: "text/csv" }),
        headers: { "Content-Disposition": 'attachment; filename="goa-trip-expenses-2026-03-02.csv"' },
      },
      "/groups/g1/export/settlements.csv": {
        status: 500,
        body: { error: { message: "boom" } },
      },
    });
  }

  it("downloads the expenses CSV under the server's filename", async () => {
    const fetchMock = setup();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    renderAt("/groups/g1");
    fireEvent.click(await screen.findByRole("button", { name: "Expenses CSV" }));
    expect(await screen.findByText("Downloaded goa-trip-expenses-2026-03-02.csv")).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/groups/g1/export/expenses.csv"))).toBe(true);
    expect(click).toHaveBeenCalledTimes(1);
    click.mockRestore();
  });

  it("shows an error if the export fails", async () => {
    setup();
    renderAt("/groups/g1");
    fireEvent.click(await screen.findByRole("button", { name: "Payments CSV" }));
    expect(await screen.findByText(/Something went wrong on our side/)).toBeInTheDocument();
  });

  it("flags recurring expenses and ones with a receipt", async () => {
    setup();
    renderAt("/groups/g1");
    expect(await screen.findByLabelText("Recurring")).toBeInTheDocument();
    expect(screen.getByLabelText("Has a receipt")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Recurring" })).toHaveAttribute("href", "/groups/g1/recurring");
  });
});
