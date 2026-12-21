import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { getDb, closeDb } from "../db/connection.js";
import { runMigrations } from "../db/migrate.js";
import { MAX_RECEIPT_BYTES } from "../receipts/fileType.js";
import {
  addEqualExpense,
  createGroup,
  JPEG_BYTES,
  PDF_BYTES,
  PNG_BYTES,
  registerUser,
} from "../test-utils/groupFixtures.js";

const app = createApp();

beforeAll(() => runMigrations(getDb()));
afterAll(() => closeDb());

async function setup(prefix: string) {
  const { groupId, users } = await createGroup(app, prefix);
  const [owner, bea, cy] = users;
  const expense = await addEqualExpense(app, groupId, owner, users, {
    description: "Dinner at Toit",
    amount: 3000,
  });
  const url = `/api/groups/${groupId}/expenses/${expense.id}/receipt`;
  return { groupId, owner, bea, cy, expense, url };
}

function upload(url: string, cookie: string, body: Buffer, type = "image/png") {
  return request(app).put(url).set("Cookie", cookie).set("Content-Type", type).send(body);
}

describe("expense receipts", () => {
  it("uploads a receipt, lists its metadata and serves the file back", async () => {
    const { groupId, bea, expense, url } = await setup("rc-basic");

    const put = await upload(url, bea.cookie, PNG_BYTES);
    expect(put.status).toBe(200);
    expect(put.body.expense.receipt).toMatchObject({
      mimeType: "image/png",
      size: PNG_BYTES.length,
      uploadedBy: bea.user.id,
    });

    const list = await request(app).get(`/api/groups/${groupId}/expenses`).set("Cookie", bea.cookie);
    const listed = list.body.expenses.find((e: { id: string }) => e.id === expense.id);
    expect(listed.receipt.mimeType).toBe("image/png");
    // The file itself is never inlined into JSON.
    expect(JSON.stringify(list.body)).not.toContain("data");

    const get = await request(app).get(url).set("Cookie", bea.cookie).buffer(true);
    expect(get.status).toBe(200);
    expect(get.headers["content-type"]).toBe("image/png");
    expect(get.headers["x-content-type-options"]).toBe("nosniff");
    expect(get.headers["cache-control"]).toContain("no-store");
    expect(get.headers["content-disposition"]).toBe('inline; filename="receipt-dinner-at-toit.png"');
    expect(Buffer.compare(get.body as Buffer, PNG_BYTES)).toBe(0);
  });

  it("decides the type from the bytes, not the Content-Type header", async () => {
    const { bea, url } = await setup("rc-sniff");
    const put = await upload(url, bea.cookie, PDF_BYTES, "image/jpeg");
    expect(put.status).toBe(200);
    expect(put.body.expense.receipt.mimeType).toBe("application/pdf");
  });

  it("rejects files that aren't images or PDFs (415)", async () => {
    const { bea, url } = await setup("rc-html");
    const html = Buffer.from("<html><script>alert(document.cookie)</script></html>");
    const res = await upload(url, bea.cookie, html, "image/png");
    expect(res.status).toBe(415);
    expect(res.body.error.message).toMatch(/JPEG, PNG, WebP or PDF/);
  });

  it("rejects an empty body (400)", async () => {
    const { bea, url } = await setup("rc-empty");
    const res = await request(app).put(url).set("Cookie", bea.cookie).set("Content-Type", "image/png");
    expect(res.status).toBe(400);
  });

  it("rejects a JSON body (400) instead of storing it", async () => {
    const { bea, url } = await setup("rc-json");
    const res = await request(app).put(url).set("Cookie", bea.cookie).send({ file: "x" });
    expect(res.status).toBe(400);
  });

  it("rejects files over 2 MB with a clear 413", async () => {
    const { bea, url } = await setup("rc-big");
    const big = Buffer.concat([JPEG_BYTES, Buffer.alloc(MAX_RECEIPT_BYTES, 0)]);
    const res = await upload(url, bea.cookie, big, "image/jpeg");
    expect(res.status).toBe(413);
    expect(res.body.error.message).toMatch(/too large/);
  });

  it("hides receipts from people outside the group (404)", async () => {
    const { url } = await setup("rc-outsider");
    const outsider = await registerUser(app, "rc-outsider-x@example.com", "Outsider");
    expect((await upload(url, outsider.cookie, PNG_BYTES)).status).toBe(404);
    expect((await request(app).get(url).set("Cookie", outsider.cookie)).status).toBe(404);
    expect((await request(app).delete(url).set("Cookie", outsider.cookie)).status).toBe(404);
  });

  it("requires a session (401)", async () => {
    const { url } = await setup("rc-anon");
    expect((await request(app).get(url)).status).toBe(401);
  });

  it("404s when an expense has no receipt, or the expense is in another group", async () => {
    const { bea, url } = await setup("rc-missing");
    expect((await request(app).get(url).set("Cookie", bea.cookie)).status).toBe(404);

    const other = await setup("rc-missing-2");
    const crossGroup = other.url.replace(other.groupId, url.split("/")[3]);
    expect((await upload(crossGroup, bea.cookie, PNG_BYTES)).status).toBe(404);
  });

  it("only the uploader or the group owner can replace or remove a receipt", async () => {
    const { owner, bea, cy, url } = await setup("rc-perms");
    await upload(url, bea.cookie, PNG_BYTES);

    expect((await upload(url, cy.cookie, JPEG_BYTES, "image/jpeg")).status).toBe(403);
    expect((await request(app).delete(url).set("Cookie", cy.cookie)).status).toBe(403);

    const replaced = await upload(url, bea.cookie, JPEG_BYTES, "image/jpeg");
    expect(replaced.status).toBe(200);
    expect(replaced.body.expense.receipt.mimeType).toBe("image/jpeg");

    expect((await request(app).delete(url).set("Cookie", owner.cookie)).status).toBe(204);
    expect((await request(app).get(url).set("Cookie", owner.cookie)).status).toBe(404);
    const after = await request(app).get(url.replace("/receipt", "")).set("Cookie", owner.cookie);
    expect(after.body.expense.receipt).toBeNull();
  });

  it("is deleted with its group", async () => {
    const { groupId, owner, bea, url } = await setup("rc-cascade");
    await upload(url, bea.cookie, PNG_BYTES);
    await request(app).delete(`/api/groups/${groupId}`).set("Cookie", owner.cookie);
    const count = getDb()
      .prepare("SELECT COUNT(*) AS c FROM expense_receipts WHERE expense_id = ?")
      .get(url.split("/")[5]) as { c: number };
    expect(count.c).toBe(0);
  });
});
