// Runs one collection against services that it starts, and gives the results.

import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { CollectionId, Service } from "../shared/config.ts";
import { SERVICES } from "../shared/config.ts";
import type { CollectionSummary, Options, Progress, TestDetails } from "../shared/report.ts";
import catalog from "./collections/catalog.ts";
import checkout from "./collections/checkout.ts";
import orders from "./collections/orders.ts";
import smoke from "./collections/smoke.ts";
import speed from "./collections/speed.ts";
import { type Addresses, attempt, type Test, type TestCollection } from "./suite.ts";

export const collections: Record<CollectionId, TestCollection> = { smoke, catalog, checkout, orders, speed };

export function chosen(id: CollectionId, { level, match }: Pick<Options, "level" | "match">): { id: string; test: Test }[] {
  const wanted = match.toLowerCase();
  return collections[id].tests
    .map((test, index) => ({ id: `${id}-${index + 1}`, test }))
    .filter(({ test }) => (level === "full" || test.critical) && test.title.toLowerCase().includes(wanted));
}

/** Milliseconds that each request to a service takes at least, roughly. */
const LATENCY = 60;

export interface StartOptions {
  firstPort?: number;
  /** Another user for the services. They can then not read the variables and files of this one. */
  runAs?: string | undefined;
}

/** Starts the services from their folders, each on its own port. */
export async function start(
  folders: Partial<Record<Service, string>>,
  { firstPort = 4100, runAs }: StartOptions = {},
) {
  const addresses = {} as Addresses;
  SERVICES.forEach((service, index) => {
    addresses[service] = `http://127.0.0.1:${firstPort + index}`;
  });
  const children = SERVICES.flatMap((service, index) => {
    const folder = folders[service];
    if (!folder) return [];
    // Without the variables of the job, because the code can be from a pull request.
    const env = {
      PATH: process.env.PATH,
      PORT: String(firstPort + index),
      BACKEND_URL: addresses.backend,
      LATENCY: String(LATENCY),
    };
    const command = runAs
      ? ["sudo", "-n", "-u", runAs, "env", "-i", ...Object.entries(env).map(([name, value]) => `${name}=${value}`), process.execPath]
      : [process.execPath];
    const [program = "", ...options] = [...command, join(folder, "server.js")];
    const child = spawn(program, options, { env, cwd: "/", stdio: ["ignore", "inherit", "inherit"] });
    // If it did not start, the tests say so.
    child.on("error", (error) => console.log(`The ${service}: ${error.message}`));
    return [child];
  });
  const stop = () => {
    for (const child of children) {
      // `sudo` runs as root, so only root can stop it. The service is the child of `sudo`.
      if (runAs) spawnSync("sudo", ["-n", "pkill", "-KILL", "-P", String(child.pid)]);
      else child.kill("SIGKILL");
    }
  };
  // A service that does not start is a result too, so the tests run anyway.
  const isUp = (address: string) => fetch(`${address}/health`).then(({ ok }) => ok, () => false);
  for (const end = Date.now() + 5000; Date.now() < end; await sleep(100)) {
    if ((await Promise.all(Object.values(addresses).map(isUp))).every(Boolean)) break;
  }
  return { addresses, stop };
}

export interface Results {
  summary: CollectionSummary;
  details: TestDetails[];
}

export async function run(
  id: CollectionId,
  addresses: Addresses,
  options: Options,
  onProgress: (progress: Progress) => void = () => {},
): Promise<Results> {
  const tests = chosen(id, options);
  const summary: CollectionSummary = { id, milliseconds: 0, tests: [] };
  const details: TestDetails[] = [];
  const start = performance.now();
  let failed = 0;
  for (const { id: testId, test } of tests) {
    onProgress({ collection: id, total: tests.length, done: summary.tests.length, failed, current: test.title });
    const attempts = [];
    do {
      attempts.push(await attempt(test, addresses, options));
    } while (attempts.at(-1)?.error && attempts.length <= options.retries);
    const error = attempts.at(-1)?.error ?? null;
    if (error) failed++;
    summary.tests.push({
      id: testId,
      title: test.title,
      status: error ? "failed" : attempts.length > 1 ? "flaky" : "passed",
      critical: test.critical,
      service: test.service,
      milliseconds: attempts.reduce((sum, { milliseconds }) => sum + milliseconds, 0),
      attempts: attempts.length,
      error: error && error.message,
    });
    details.push({ id: testId, attempts });
  }
  summary.milliseconds = Math.round(performance.now() - start);
  onProgress({ collection: id, total: tests.length, done: summary.tests.length, failed, current: null });
  return { summary, details };
}
