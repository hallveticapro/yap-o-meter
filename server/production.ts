import path from "node:path";
import { createApp, serveStatic } from "./app";

const app = createApp();
serveStatic(app, path.join(import.meta.dirname, "public"));
const port = Number(process.env.PORT || 5000);
app.listen(port, "0.0.0.0", () => {
  console.log(`Yap-o-Meter listening on port ${port}`);
});
