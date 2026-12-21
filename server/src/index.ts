import { createServer } from "node:http";
import { env } from "./config/env.js";
import { getDb } from "./db/connection.js";
import { runMigrations } from "./db/migrate.js";
import { createApp } from "./app.js";
import { attachRealtime } from "./realtime/socketServer.js";

const db = getDb();
runMigrations(db);

const app = createApp();
// Socket.IO shares the HTTP server (and port) with the REST API.
const server = createServer(app);
attachRealtime(server);

server.listen(env.PORT, () => {
  console.log(`SettleUp server listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});
