import { createServer } from "node:http";
import { env } from "./config/env.js";
import { getDb } from "./db/connection.js";
import { runMigrations } from "./db/migrate.js";
import { createApp } from "./app.js";
import { attachRealtime } from "./realtime/socketServer.js";
import { startRecurringScheduler } from "./recurring/runDue.js";

const db = getDb();
runMigrations(db);

const app = createApp();
// Socket.IO shares the HTTP server (and port) with the REST API.
const server = createServer(app);
attachRealtime(server);
// Catch up on recurring expenses that fell due while the server was down, then hourly.
startRecurringScheduler(db);

server.listen(env.PORT, () => {
  console.log(`SettleUp server listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});
