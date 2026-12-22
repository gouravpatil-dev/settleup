import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { getDb, closeDb } from "../db/connection.js";
import { runMigrations } from "../db/migrate.js";
import { addEqualExpense, createGroup, PNG_BYTES, registerUser } from "../test-utils/groupFixtures.js";

const app = createApp();

beforeAll(() => runMigrations(getDb()));
afterAll(() => closeDb());

function parseCsv(text: string): string[][] {
  // Good enough for these fixtures: no embedded newlines.
  return text
    .replace(/^\uFEFF/, "")
    .trimEnd()
    .split("\r\n")
    .map((line) => {
      const cells: string[] = [];
      let cur = "";
      let quoted = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (quoted) {
          if (ch === '"' && line[i + 1] === '"') {
            cur += '"';
            i++;
          } else if (ch === '"') quoted = false;
          else cur += ch;
        } else if (ch === '"') quoted = true;
        else if (ch === ",") {
          cells.push(cur);
          cur = "";
        } else cur += ch;
      }
      cells.push(cur);
      return cells;
    });
}

describe("GET /api/groups/:groupId/export/expenses.csv", () => {
  it("exports every expense, oldest first, with a share column per person", async () => {
    const { groupId, users } = await createGroup(app, "ex-basic", ["Asha", "Bilal", "Chen"]);
    const [asha, bilal, chen] = users;
    await addEqualExpense(app, groupId, asha, users, {
      description: "Groceries, veg",
      amount: 1000,
      date: "2026-03-02",
      category: "Food",
    });
    const cab = await addEqualExpense(app, groupId, bilal, [asha, bilal], {
      description: "Cab",
      amount: 501,
      date: "2026-03-01",
      notes: 'Said "airport"',
    });
    await request(app)
      .put(`/api/groups/${groupId}/expenses/${cab.id}/receipt`)
      .set("Cookie", bilal.cookie)
      .set("Content-Type", "image/png")
      .send(PNG_BYTES);

    const res = await request(app)
      .get(`/api/groups/${groupId}/export/expenses.csv`)
      .set("Cookie", chen.cookie);

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(res.headers["content-disposition"]).toMatch(
      /^attachment; filename="ex-basic-group-expenses-\d{4}-\d{2}-\d{2}\.csv"$/
    );
    expect(res.text.startsWith("\uFEFF")).toBe(true);

    const [header, ...rows] = parseCsv(res.text);
    expect(header).toEqual([
      "Date", "Description", "Category", "Paid by", "Amount", "Currency", "Split",
      "Recurring", "Receipt", "Notes", "Asha share", "Bilal share", "Chen share",
    ]);
    expect(rows).toEqual([
      ["2026-03-01", "Cab", "", "Bilal", "5.01", "INR", "Equal", "No", "Yes", 'Said "airport"', "2.51", "2.50", ""],
      ["2026-03-02", "Groceries, veg", "Food", "Asha", "10.00", "INR", "Equal", "No", "No", "", "3.34", "3.33", "3.33"],
    ]);
  });

  it("keeps people who have left the group, and guards against formula injection", async () => {
    const { groupId, users } = await createGroup(app, "ex-left", ["Asha", "Bilal"]);
    const [asha, bilal] = users;
    // Bilal pays for himself only, so his balance stays zero and he can be removed.
    await addEqualExpense(app, groupId, bilal, [bilal], {
      description: "=HYPERLINK(\"http://evil\",\"click\")",
      amount: 200,
    });
    const removed = await request(app)
      .delete(`/api/groups/${groupId}/members/${bilal.user.id}`)
      .set("Cookie", asha.cookie);
    expect(removed.status).toBe(204);

    const res = await request(app)
      .get(`/api/groups/${groupId}/export/expenses.csv`)
      .set("Cookie", asha.cookie);
    const [header, row] = parseCsv(res.text);
    expect(header.slice(-2)).toEqual(["Asha share", "Bilal share"]);
    expect(row[1]).toBe("'=HYPERLINK(\"http://evil\",\"click\")");
    expect(row[3]).toBe("Bilal");
  });

  it("tells apart two people with the same name", async () => {
    const { groupId, users } = await createGroup(app, "ex-dupe", ["Sam", "Sam"]);
    await addEqualExpense(app, groupId, users[0], users, { description: "Tea", amount: 100 });
    const res = await request(app)
      .get(`/api/groups/${groupId}/export/expenses.csv`)
      .set("Cookie", users[0].cookie);
    const [header] = parseCsv(res.text);
    expect(header.slice(-2)).toEqual([
      "Sam (ex-dupe-0@example.com) share",
      "Sam (ex-dupe-1@example.com) share",
    ]);
  });

  it("exports just a header for an empty group", async () => {
    const { groupId, users } = await createGroup(app, "ex-empty", ["Solo"]);
    const res = await request(app)
      .get(`/api/groups/${groupId}/export/expenses.csv`)
      .set("Cookie", users[0].cookie);
    expect(parseCsv(res.text)).toHaveLength(1);
  });

  it("is only available to group members", async () => {
    const { groupId } = await createGroup(app, "ex-private", ["Asha"]);
    const outsider = await registerUser(app, "ex-private-x@example.com", "X");
    const res = await request(app)
      .get(`/api/groups/${groupId}/export/expenses.csv`)
      .set("Cookie", outsider.cookie);
    expect(res.status).toBe(404);
    expect((await request(app).get(`/api/groups/${groupId}/export/expenses.csv`)).status).toBe(401);
  });
});

describe("CSV export from the browser app (regression)", () => {
  it("exposes Content-Disposition to the app's origin so the filename survives", async () => {
    const { groupId, users } = await createGroup(app, "ex-cors", ["Asha"]);
    const res = await request(app)
      .get(`/api/groups/${groupId}/export/expenses.csv`)
      .set("Origin", "http://localhost:5173")
      .set("Cookie", users[0].cookie);
    expect(res.headers["access-control-expose-headers"]).toContain("Content-Disposition");
  });
});

describe("GET /api/groups/:groupId/export/settlements.csv", () => {
  it("exports recorded payments, oldest first", async () => {
    const { groupId, users } = await createGroup(app, "ex-pay", ["Asha", "Bilal"]);
    const [asha, bilal] = users;
    await addEqualExpense(app, groupId, asha, users, { description: "Hotel", amount: 10000 });
    for (const [date, amount, note] of [
      ["2026-04-02", 2000, "UPI, second half"],
      ["2026-04-01", 3000, undefined],
    ] as const) {
      const r = await request(app)
        .post(`/api/groups/${groupId}/settlements`)
        .set("Cookie", bilal.cookie)
        .send({ fromUserId: bilal.user.id, toUserId: asha.user.id, amount, date, note });
      expect(r.status).toBe(201);
    }

    const res = await request(app)
      .get(`/api/groups/${groupId}/export/settlements.csv`)
      .set("Cookie", asha.cookie);
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toMatch(/ex-pay-group-payments-/);
    expect(parseCsv(res.text)).toEqual([
      ["Date", "From", "To", "Amount", "Currency", "Note", "Recorded by"],
      ["2026-04-01", "Bilal", "Asha", "30.00", "INR", "", "Bilal"],
      ["2026-04-02", "Bilal", "Asha", "20.00", "INR", "UPI, second half", "Bilal"],
    ]);
  });
});
