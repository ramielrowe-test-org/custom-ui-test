// Runs all collections against the services in this folder: `npm run shop-tests`.

import { join } from "node:path";
import { COLLECTIONS, DEFAULT_TIME_LIMIT } from "../shared/config.ts";
import type { Options } from "../shared/report.ts";
import { run, start } from "./run.ts";

const folder = (service: string) => join(import.meta.dirname, "../services", service);
const services = { frontend: folder("frontend"), backend: folder("backend"), worker: folder("worker") };
const options: Options = {
  collections: COLLECTIONS.map(({ id }) => id),
  level: "full",
  match: "",
  retries: 0,
  timeLimit: DEFAULT_TIME_LIMIT,
};
let failed = 0;
for (const { id, title } of COLLECTIONS) {
  const { addresses, stop } = await start(services);
  const { summary } = await run(id, addresses, options);
  stop();
  console.log(`\n${title} (${summary.milliseconds} ms)`);
  for (const test of summary.tests) {
    if (test.status === "failed") failed++;
    console.log(`  ${test.status === "failed" ? "✗" : "✓"} ${test.title}${test.error ? `\n    ${test.error}` : ""}`);
  }
}
process.exitCode = failed ? 1 : 0;
