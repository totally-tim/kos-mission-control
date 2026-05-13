import { createApp } from "./server";

const hostname = process.env.HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 8787);
const app = createApp();

Bun.serve({
  hostname,
  port,
  fetch: app.fetch,
});

console.log(`kos-mission-control server listening on http://${hostname}:${port}`);
