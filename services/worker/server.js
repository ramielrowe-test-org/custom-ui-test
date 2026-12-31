// Takes jobs from the backend: it confirms orders by email, and ships them.
import { createServer } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import about from "./package.json" with { type: "json" };

const PORT = Number(process.env.PORT ?? 4200);
const BACKEND_URL = process.env.BACKEND_URL ?? "http://127.0.0.1:4100";
const LATENCY = Number(process.env.LATENCY ?? 0);

let done = 0;
let lastError = null;

async function send(method, path, body) {
  const response = await fetch(BACKEND_URL + path, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}`);
  return response.json();
}

const work = {
  confirm: (orderId) => send("PATCH", `/orders/${orderId}`, { email: "Thank you for your order" }),
  ship: (orderId) => send("PATCH", `/orders/${orderId}`, { status: "shipped", email: "Your order is on its way" }),
};

async function run() {
  for (;;) {
    try {
      const { job } = await send("POST", "/jobs");
      lastError = null;
      if (job) {
        await sleep(LATENCY);
        await work[job.type](job.orderId);
        done++;
        continue;
      }
    } catch (error) {
      lastError = error.message;
    }
    await sleep(100);
  }
}

createServer((_request, response) => {
  const body = { status: "ok", service: "worker", version: about.version, done, lastError };
  response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
}).listen(PORT, "127.0.0.1", run);
