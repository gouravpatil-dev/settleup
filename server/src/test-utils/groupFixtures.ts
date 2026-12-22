import request from "supertest";
import type { Express } from "express";
import { extractSessionCookie } from "./cookies.js";

export interface TestUser {
  cookie: string;
  user: { id: string; email: string; name: string };
}

export async function registerUser(app: Express, email: string, name: string): Promise<TestUser> {
  const res = await request(app)
    .post("/api/auth/register")
    .send({ email, name, password: "correct-horse-battery" });
  return { cookie: extractSessionCookie(res), user: res.body.user };
}

/** A group owned by the first user, with every other user added as a member. */
export async function createGroup(
  app: Express,
  prefix: string,
  names: string[] = ["Owner", "Bea", "Cy"]
): Promise<{ groupId: string; users: TestUser[] }> {
  const users: TestUser[] = [];
  for (const [i, name] of names.entries()) {
    users.push(await registerUser(app, `${prefix}-${i}@example.com`, name));
  }
  const created = await request(app)
    .post("/api/groups")
    .set("Cookie", users[0].cookie)
    .send({ name: `${prefix} group` });
  const groupId = created.body.group.id as string;
  for (const u of users.slice(1)) {
    await request(app)
      .post(`/api/groups/${groupId}/members`)
      .set("Cookie", users[0].cookie)
      .send({ email: u.user.email });
  }
  return { groupId, users };
}

export async function addEqualExpense(
  app: Express,
  groupId: string,
  payer: TestUser,
  everyone: TestUser[],
  fields: { description: string; amount: number; date?: string; category?: string; notes?: string }
) {
  const res = await request(app)
    .post(`/api/groups/${groupId}/expenses`)
    .set("Cookie", payer.cookie)
    .send({
      date: "2026-03-01",
      ...fields,
      paidBy: payer.user.id,
      splitType: "equal",
      participants: everyone.map((u) => ({ userId: u.user.id })),
    });
  if (res.status !== 201) throw new Error(`expense failed: ${JSON.stringify(res.body)}`);
  return res.body.expense as { id: string };
}

// Smallest valid files of each kind, for upload tests.
export const PNG_BYTES = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000001000000010806000000" +
    "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082",
  "hex"
);
export const JPEG_BYTES = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60, 1)]);
export const PDF_BYTES = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
