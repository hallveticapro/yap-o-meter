import { createServer } from "node:http";
import { createApp } from "./app";
import { setupVite } from "./vite";

const app = createApp({ development: true });
const server = createServer(app);

async function startDevelopmentServer() {
  await setupVite(app, server);
  const port = Number(process.env.PORT || 5000);
  const host = process.env.DEV_BIND_HOST || "127.0.0.1";
  server.listen(port, host, () => {
    console.log(`Yap-o-Meter development server listening on http://${host}:${port}`);
  });
}

void startDevelopmentServer();
