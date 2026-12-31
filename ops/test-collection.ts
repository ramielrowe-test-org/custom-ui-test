// A job of the workflow `test-suite`. The mock environments have no servers. So this starts the commits that are
// deployed on the runner, and runs one collection of tests against them.

import { execFile, execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { oneOf, object } from "../shared/checks.ts";
import { COLLECTIONS, SERVICES, type Service } from "../shared/config.ts";
import { type Progress, readOptions, readTested } from "../shared/report.ts";
import { run, start } from "../tests/run.ts";
import { env } from "./github.ts";

const id = oneOf(
  env("COLLECTION"),
  COLLECTIONS.map(({ id }) => id),
  "COLLECTION",
);
const plan = object(JSON.parse(readFileSync("out/plan.json", "utf8")));
const [options, tested] = [readOptions(plan.options), readTested(plan.tested)];

// Outside the workspace, because another user has to read it.
const place = mkdtempSync(join(tmpdir(), "services-"));
chmodSync(place, 0o755);
const folders: Partial<Record<Service, string>> = {};
for (const service of SERVICES) {
  const release = tested[service];
  if (!release) continue;
  if (!/^[0-9a-f]{40}$/.test(release.sha)) throw new Error("This is no SHA");
  const folder = join(place, service);
  mkdirSync(folder, { recursive: true });
  execFileSync("git", ["fetch", "--quiet", "--depth=1", "origin", release.sha]);
  const archive = execFileSync("git", ["archive", `${release.sha}:services/${service}`]);
  execFileSync("tar", ["-x", "-C", folder], { input: archive });
  folders[service] = folder;
}

/** Shows in the app how far this is. Without the app, nothing happens. It never holds up a test. */
let sending = Promise.resolve();
let waiting: Progress | null = null;
function report(progress: Progress) {
  waiting = progress;
  sending = sending.then(async () => {
    if (!waiting) return;
    const value = JSON.stringify(waiting);
    waiting = null;
    await new Promise<void>((done) => execFile("live-data", ["set", "tests", value], () => done()));
  });
}

const { addresses, stop } = await start(folders, { runAs: process.env.RUN_SERVICES_AS });
const results = await run(id, addresses, options, report);
stop();
await sending;

mkdirSync("out/results", { recursive: true });
writeFileSync(`out/results/${id}.json`, JSON.stringify(results));
for (const { title, status, milliseconds, error } of results.summary.tests) {
  console.log(`${status.padEnd(7)} ${title} (${milliseconds} ms)${error ? `\n        ${error}` : ""}`);
}
// Without waiting for the services. Those of another user cannot be stopped from here, and end with the job.
process.exit(results.summary.tests.some(({ status }) => status === "failed") ? 1 : 0);
