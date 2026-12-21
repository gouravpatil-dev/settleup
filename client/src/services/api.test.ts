import { describe, it, expect, vi, beforeEach } from "vitest";
import { apiFetch, ApiError } from "./api";

beforeEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(impl: (...args: unknown[]) => unknown) {
  const fn = vi.fn().mockImplementation(impl);
  vi.stubGlobal("fetch", fn);
  return fn;
}

describe("apiFetch", () => {
  it("explains a network failure instead of showing 'Failed to fetch'", async () => {
    stubFetch(() => Promise.reject(new TypeError("Failed to fetch")));
    await expect(apiFetch("/groups")).rejects.toMatchObject({
      status: 0,
      message: expect.stringMatching(/Can't reach the SettleUp server/),
    });
  });

  it("uses the server's error message and keeps field details", async () => {
    stubFetch(() =>
      Promise.resolve({
        ok: false,
        status: 400,
        json: async () => ({
          error: { message: "Password must be at least 8 characters", details: { password: ["too short"] } },
        }),
      })
    );
    const err = (await apiFetch("/auth/register", { method: "POST", body: "{}" }).catch(
      (e: unknown) => e
    )) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.message).toBe("Password must be at least 8 characters");
    expect(err.details).toEqual({ password: ["too short"] });
  });

  it("never shows raw server internals for a 500", async () => {
    stubFetch(() =>
      Promise.resolve({
        ok: false,
        status: 500,
        json: async () => ({ error: { message: "Internal server error", debug: "SQLITE_BUSY" } }),
      })
    );
    await expect(apiFetch("/groups")).rejects.toThrow(/Something went wrong on our side/);
  });

  it("merges custom headers with the JSON content type (regression)", async () => {
    const fn = stubFetch(() => Promise.resolve({ ok: true, status: 200, json: async () => ({}) }));
    await apiFetch("/groups", { method: "POST", body: "{}", headers: { "X-Test": "1" } });
    const init = fn.mock.calls[0][1] as RequestInit;
    expect(init.headers).toEqual({ "Content-Type": "application/json", "X-Test": "1" });
    expect(init.credentials).toBe("include");
  });

  it("returns undefined for 204 No Content", async () => {
    stubFetch(() => Promise.resolve({ ok: true, status: 204, json: async () => undefined }));
    await expect(apiFetch("/auth/logout", { method: "POST" })).resolves.toBeUndefined();
  });
});
