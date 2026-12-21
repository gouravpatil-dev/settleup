type Handler = (...args: unknown[]) => void;

/**
 * Stand-in for a socket.io-client Socket. Tests play the server's part:
 * serverConnect(), serverEmit(), drop(), kick().
 */
export class FakeSocket {
  connected = false;
  active = false;
  connectCalls = 0;
  disconnectCalls = 0;
  private handlers = new Map<string, Set<Handler>>();

  on(event: string, handler: Handler) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event)!.add(handler);
    return this;
  }

  removeAllListeners() {
    this.handlers.clear();
    return this;
  }

  connect() {
    this.connectCalls++;
    this.active = true;
    return this;
  }

  disconnect() {
    this.disconnectCalls++;
    this.active = false;
    this.connected = false;
    return this;
  }

  private fire(event: string, ...args: unknown[]) {
    this.handlers.get(event)?.forEach((h) => h(...args));
  }

  serverConnect() {
    this.connected = true;
    this.fire("connect");
  }

  serverEmit(event: string, payload: unknown) {
    this.fire(event, payload);
  }

  /** Network drop: socket.io keeps retrying. */
  drop() {
    this.connected = false;
    this.fire("disconnect", "transport close");
  }

  /** Server closed it on purpose (logout / expired session): no retry. */
  kick() {
    this.connected = false;
    this.active = false;
    this.fire("disconnect", "io server disconnect");
  }

  /** Handshake refused (e.g. invalid session). */
  refuse() {
    this.active = false;
    this.fire("connect_error", new Error("Session expired or invalid"));
  }
}

export const fakeSockets: FakeSocket[] = [];

export function latestSocket(): FakeSocket {
  const s = fakeSockets[fakeSockets.length - 1];
  if (!s) throw new Error("No socket was created");
  return s;
}
