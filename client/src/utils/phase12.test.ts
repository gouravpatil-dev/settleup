import { describe, it, expect } from "vitest";
import { describeFrequency } from "./recurring";
import { formatBytes } from "./files";
import { formatTimestampDate } from "./date";
import { describeActivity } from "./activity";
import { receiptFileProblem } from "../services/expenses";
import type { GroupActivityEvent } from "../types";

describe("describeFrequency", () => {
  it("reads naturally for one and for several", () => {
    expect(describeFrequency("weekly", 1)).toBe("Every week");
    expect(describeFrequency("weekly", 2)).toBe("Every 2 weeks");
    expect(describeFrequency("monthly", 3)).toBe("Every 3 months");
    expect(describeFrequency("yearly", 1)).toBe("Every year");
  });
});

describe("formatBytes", () => {
  it("picks a sensible unit", () => {
    expect(formatBytes(812)).toBe("812 B");
    expect(formatBytes(48213)).toBe("47 KB");
    expect(formatBytes(1572864)).toBe("1.5 MB");
  });
});

describe("receiptFileProblem", () => {
  it("accepts images and PDFs up to 2 MB", () => {
    expect(receiptFileProblem(new File(["x"], "a.webp", { type: "image/webp" }))).toBeNull();
    expect(receiptFileProblem(new File(["x"], "a.pdf", { type: "application/pdf" }))).toBeNull();
  });

  it("rejects other types and big files", () => {
    expect(receiptFileProblem(new File(["x"], "a.gif", { type: "image/gif" }))).toMatch(/JPEG, PNG, WebP or PDF/);
    expect(
      receiptFileProblem(new File([new Uint8Array(2 * 1024 * 1024 + 1)], "a.png", { type: "image/png" }))
    ).toMatch(/2 MB/);
  });
});

describe("describeActivity (Phase 12 events)", () => {
  const base: Omit<GroupActivityEvent, "type"> = {
    id: "ev1",
    groupId: "g1",
    groupName: "Flat 4B",
    actor: { id: "u-a", name: "Asha" },
    at: "2026-03-01T10:00:00Z",
  };

  it("describes receipts and schedules", () => {
    const expense = { id: "e1", description: "Groceries", amount: 120000, currency: "INR" };
    expect(describeActivity({ ...base, type: "receipt.added", expense }, "u-b")).toBe(
      "Asha added a receipt to “Groceries” in Flat 4B"
    );
    expect(
      describeActivity(
        { ...base, type: "recurring.created", recurring: { id: "r1", description: "Rent", amount: 3000000 } },
        "u-b"
      )
    ).toBe("Asha set up “Rent” (₹30,000.00) to repeat in Flat 4B");
    expect(
      describeActivity(
        { ...base, type: "recurring.generated", recurring: { id: "r1", description: "Rent", amount: 1, count: 3 } },
        "u-b"
      )
    ).toBe("3 “Rent” expenses fell due in Flat 4B");
    expect(
      describeActivity(
        { ...base, type: "recurring.deleted", recurring: { id: "r1", description: "Rent", amount: 1 } },
        "u-b"
      )
    ).toBe("Asha stopped the recurring expense “Rent” in Flat 4B");
  });
});

describe("formatTimestampDate (regression)", () => {
  it("reads a server UTC timestamp in the local time zone", () => {
    // Tests run with TZ=Asia/Kolkata (see vitest config): 19:11 UTC is 00:41 the next day there.
    expect(formatTimestampDate("2026-12-21 19:11:02")).toBe("22 Dec 2026");
    expect(formatTimestampDate("2026-12-21 10:00:00")).toBe("21 Dec 2026");
  });

  it("falls back to the plain date for anything else", () => {
    expect(formatTimestampDate("2026-03-02")).toBe("2 Mar 2026");
  });
});
