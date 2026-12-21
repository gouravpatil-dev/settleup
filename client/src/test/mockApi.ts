import { vi } from "vitest";

export interface MockResponse {
  status?: number;
  body?: unknown;
}

type Handler = MockResponse | ((init: RequestInit | undefined) => MockResponse);

/**
 * Routes fetch() calls by "METHOD /path" (path relative to /api).
 * The longest matching key wins, so "/groups/g1/balances" beats "/groups".
 * Returns the mock so tests can inspect calls.
 */
export function mockApi(routes: Record<string, Handler>) {
  const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    const method = (init?.method ?? "GET").toUpperCase();
    const path = url.replace(/^.*\/api/, "");
    const candidates = Object.keys(routes)
      .map((key) => {
        const [m, p] = key.includes(" ") ? key.split(" ") : ["GET", key];
        return { key, m, p };
      })
      .filter(({ m, p }) => m === method && (path === p || path.startsWith(p + "?")))
      .sort((a, b) => b.p.length - a.p.length);

    const handler = candidates[0] ? routes[candidates[0].key] : undefined;
    const res: MockResponse = handler
      ? typeof handler === "function"
        ? handler(init)
        : handler
      : { status: 404, body: { error: { message: `not mocked: ${method} ${path}` } } };
    const status = res.status ?? 200;
    return Promise.resolve({
      ok: status >= 200 && status < 300,
      status,
      json: async () => res.body,
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** The parsed JSON body of the first call matching METHOD and path. */
export function bodyOf(fetchMock: ReturnType<typeof vi.fn>, method: string, path: string): unknown {
  const call = fetchMock.mock.calls.find(
    ([url, init]) =>
      (init?.method ?? "GET").toUpperCase() === method && String(url).endsWith(path)
  );
  return call ? JSON.parse(call[1].body) : undefined;
}

export const alice = { id: "u-alice", email: "alice@example.com", name: "Alice Rao", createdAt: "2026-01-01" };
export const bob = { id: "u-bob", email: "bob@example.com", name: "Bob Shah", createdAt: "2026-01-01" };
export const carol = { id: "u-carol", email: "carol@example.com", name: "Carol Dsouza", createdAt: "2026-01-01" };

export const group = {
  id: "g1",
  name: "Goa trip",
  createdBy: alice.id,
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
};

export function member(user: typeof alice, role: "owner" | "member" = "member") {
  return {
    id: `m-${user.id}`,
    groupId: group.id,
    userId: user.id,
    role,
    joinedAt: "2026-01-01",
    name: user.name,
    email: user.email,
  };
}
