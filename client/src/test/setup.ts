import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";
import { fakeSockets, FakeSocket } from "./fakeSocket";

// Never open a real Socket.IO connection from jsdom. Tests that care
// about live updates drive the fake via test/fakeSocket.ts.
vi.mock("../services/realtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../services/realtime")>();
  return {
    ...actual,
    createRealtimeSocket: () => {
      const socket = new FakeSocket();
      fakeSockets.push(socket);
      return socket;
    },
  };
});
