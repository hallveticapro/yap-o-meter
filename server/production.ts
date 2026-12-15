import path from "node:path";
import { createApp, serveStatic } from "./app";

const app = createApp();
serveStatic(app, path.join(import.meta.dirname, "public"));
const port = Number(process.env.PORT || 5000);
const server = app.listen(port, "0.0.0.0", () => {
  console.log(`Yap-o-Meter listening on port ${port}`);
});

function shutdown() {
  server.close();
  setTimeout(() => server.closeAllConnections(), 5_000).unref();
}

process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
