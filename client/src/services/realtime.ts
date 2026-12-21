import { io, type Socket } from "socket.io-client";
import { API_BASE_URL } from "./api";

/** The event name the server emits group activity on. */
export const GROUP_EVENT = "group:activity";

/**
 * Socket.IO lives on the same server as the REST API, at its root
 * rather than under /api, so strip the /api suffix from the API URL.
 */
export function socketUrl(apiBaseUrl: string = API_BASE_URL): string {
  return apiBaseUrl.replace(/\/api\/?$/, "");
}

/**
 * Opens the live-updates connection. The session cookie goes along
 * (withCredentials), which is how the server knows who this is.
 * Kept in its own module so tests can swap in a fake socket.
 */
export function createRealtimeSocket(): Socket {
  return io(socketUrl(), {
    withCredentials: true,
    autoConnect: false,
    // Back off up to 10s between attempts so a down server isn't hammered.
    reconnectionDelayMax: 10_000,
  });
}
