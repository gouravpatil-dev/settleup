import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";

const app = createApp();

describe("POST /api/algorithm/optimize", () => {
  it("optimizes the spec's worked example with no authentication required", async () => {
    const res = await request(app)
      .post("/api/algorithm/optimize")
      .send({
        balances: [
          { id: "A", balance: 500 },
          { id: "B", balance: 100 },
          { id: "C", balance: -300 },
          { id: "D", balance: -300 },
        ],
      });

    expect(res.status).toBe(200);
    expect(res.body.transactions).toEqual([
      { from: "C", to: "A", amount: 300 },
      { from: "D", to: "A", amount: 200 },
      { from: "D", to: "B", amount: 100 },
    ]);
    expect(res.body.steps).toHaveLength(3);
    expect(res.body.creditors.map((c: { id: string }) => c.id)).toEqual(["A", "B"]);
    expect(res.body.debtors.map((d: { id: string }) => d.id)).toEqual(["C", "D"]);
  });

  it("returns the greedy plan and the best plan side by side", async () => {
    const res = await request(app)
      .post("/api/algorithm/optimize")
      .send({
        balances: [600, 500, -400, -300, -300, -100].map((balance, i) => ({ id: `P${i}`, balance })),
      });
    expect(res.status).toBe(200);
    expect(res.body.transactions).toHaveLength(5);
    expect(res.body.best).toMatchObject({ method: "exact", isMinimal: true, greedyTransactionCount: 5 });
    expect(res.body.best.transactions).toHaveLength(4);
    expect(res.body.best.groups).toHaveLength(2);
  });

  it("rejects balances that don't net to zero (400)", async () => {
    const res = await request(app)
      .post("/api/algorithm/optimize")
      .send({
        balances: [
          { id: "A", balance: 500 },
          { id: "B", balance: -300 },
        ],
      });
    expect(res.status).toBe(400);
  });

  it("rejects duplicate ids (400)", async () => {
    const res = await request(app)
      .post("/api/algorithm/optimize")
      .send({
        balances: [
          { id: "A", balance: 100 },
          { id: "A", balance: -100 },
        ],
      });
    expect(res.status).toBe(400);
  });

  it("rejects fewer than two people (400)", async () => {
    const res = await request(app)
      .post("/api/algorithm/optimize")
      .send({ balances: [{ id: "A", balance: 0 }] });
    expect(res.status).toBe(400);
  });

  it("rejects more than 30 people (400)", async () => {
    const balances = Array.from({ length: 31 }, (_, i) => ({ id: `p${i}`, balance: 0 }));
    const res = await request(app).post("/api/algorithm/optimize").send({ balances });
    expect(res.status).toBe(400);
  });

  it("returns an empty plan when everyone is already at zero", async () => {
    const res = await request(app)
      .post("/api/algorithm/optimize")
      .send({
        balances: [
          { id: "A", balance: 0 },
          { id: "B", balance: 0 },
        ],
      });
    expect(res.status).toBe(200);
    expect(res.body.transactions).toEqual([]);
  });

  it("rejects a non-integer balance (400)", async () => {
    const res = await request(app)
      .post("/api/algorithm/optimize")
      .send({
        balances: [
          { id: "A", balance: 100.5 },
          { id: "B", balance: -100.5 },
        ],
      });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe("Balances must be whole numbers");
  });
});

describe("GET /api/algorithm/benchmark", () => {
  it("times each solver on growing groups, with no authentication required", async () => {
    const res = await request(app).get("/api/algorithm/benchmark");
    expect(res.status).toBe(200);
    expect(res.body.rows.map((r: { people: number }) => r.people)).toEqual([6, 8, 10, 12, 14, 16, 18]);
    for (const row of res.body.rows) {
      expect(row.greedyMicros).toBeGreaterThan(0);
      expect(row.exactMicros).toBeGreaterThan(0);
      expect(row.exactPayments).toBeLessThanOrEqual(row.greedyPayments);
      // The search with payment rules stops at 14 people.
      if (row.people <= 14) expect(row.rulesMicros).toBeGreaterThan(0);
      else expect(row.rulesMicros).toBeNull();
    }
  });

  it("measures only once, however often it's asked", async () => {
    const [first, second] = await Promise.all([
      request(app).get("/api/algorithm/benchmark"),
      request(app).get("/api/algorithm/benchmark"),
    ]);
    // Two separate measurements would never agree to the last digit.
    expect(second.body).toEqual(first.body);
  });
});
