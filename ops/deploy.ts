// The steps of a deploy job. There are no servers, so it only pretends to roll out. The deployment that it creates
// on GitHub is real, and says what is in the environment.

import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { oneOf, text } from "../shared/checks.ts";
import { ENVIRONMENTS } from "../shared/config.ts";
import { nameOf, ownersOf, type PlannedTarget, type Release, readPlan, releaseOf, sameSource } from "../shared/deployments.ts";
import { type Api, complain, connect, env, readRunning, requester, runUrl, setOutput } from "./github.ts";

const environment = oneOf(env("ENVIRONMENT"), ENVIRONMENTS, "environment");
const [target] = readTargets([JSON.parse(env("TARGET"))]) as [PlannedTarget];
const { service } = target;

/** The same check as for a whole plan. */
function readTargets(targets: unknown): PlannedTarget[] {
  return readPlan({ environment, services: [], requestedBy: "", note: "", source: { type: "main" }, targets }).targets;
}

/** Shows in the app how far this is. Without the app, nothing happens. */
async function report(phase: string, done: number, total: number) {
  const value = JSON.stringify({ service, phase, done, total });
  await promisify(execFile)("live-data", ["set", "deploy", value]).catch(() => {});
}

async function setStatus(api: Api, id: string | number, state: string, description: string) {
  await api("POST", `/deployments/${id}/statuses`, {
    state,
    description: description.slice(0, 140),
    log_url: `${runUrl()}/job/${text(process.env.JOB_ID, "JOB_ID")}`,
    // The services share the environment, so `finish` marks only the earlier ones of this service.
    auto_inactive: false,
  });
}

/** Someone can run a failed job again much later, and then the plan does not run again. */
async function outdated(api: Api): Promise<string | null> {
  const running = await readRunning(api, environment);
  if ((running[service]?.deploymentId ?? null) !== (target.from?.deploymentId ?? null)) {
    return `Another deployment of ${service} came first`;
  }
  const { source } = target;
  if (source.type === "main") return null;
  const { state } = await api("GET", `/pulls/${source.number}`);
  if (state !== "open") return `${nameOf(source)} is closed`;
  // This run replaces these services too, but maybe not yet.
  for (const each of readTargets(JSON.parse(env("TARGETS")))) delete running[each.service];
  const other = ownersOf(running).find((owner) => !sameSource(owner, source));
  return other ? `${nameOf(other)} has ${environment} now` : null;
}

async function start() {
  const api = connect();
  const problem = await outdated(api);
  if (problem) {
    complain(`${problem}. Start a new deployment`);
    process.exit(1);
  }
  const { sha, version, message, source } = target;
  const payload: Release = { service, version, sha, message, source, requestedBy: requester(), note: env("NOTE").slice(0, 500) };
  const deployment = await api("POST", "/deployments", {
    ref: sha,
    environment,
    task: `deploy:${service}`,
    description: `${service} ${version} from ${nameOf(source)}`.slice(0, 140),
    payload,
    auto_merge: false,
    required_contexts: [],
    production_environment: environment === "production",
  });
  setOutput("id", String(deployment.id));
  await setStatus(api, deployment.id, "in_progress", "Building");
}

/** Never runs the code, because this job can write deployments. */
async function build() {
  await report("Building", 0, 1);
  const folder = join("source/services", service);
  const files = readdirSync(folder).filter((name) => /\.(js|json)$/.test(name)).sort();
  const digest = createHash("sha256");
  for (const name of files) {
    if (name.endsWith(".js")) execFileSync(process.execPath, ["--check", join(folder, name)], { stdio: "inherit" });
    digest.update(name).update(readFileSync(join(folder, name)));
  }
  await sleep(1500);
  console.log(`Built ${service} ${target.version} from ${target.sha}: ${files.length} files, sha256:${digest.digest("hex")}`);
}

const COPIES = { staging: 2, production: 4 };

async function rollOut() {
  const total = COPIES[environment];
  for (let done = 0; done < total; done++) {
    await report("Rolling out", done, total);
    console.log(`Replacing copy ${done + 1} of ${total}`);
    await sleep(2000);
  }
  await report("Checking", total, total);
  console.log("All copies answer with the new version");
  await sleep(1000);
}

async function finish() {
  const api = connect();
  const [id, outcome] = [env("DEPLOYMENT_ID"), env("OUTCOME")];
  if (outcome !== "success") {
    await setStatus(api, id, "failure", outcome === "cancelled" ? "Cancelled" : "Failed");
    await report(outcome === "cancelled" ? "Cancelled" : "Failed", 0, 1);
    return;
  }
  await setStatus(api, id, "success", `${service} ${target.version} is live`);
  await report("Live", 1, 1);
  const older = await api("GET", `/deployments?environment=${environment}&task=deploy:${service}&per_page=10`);
  for (const deployment of older) {
    if (String(deployment.id) === id || releaseOf(deployment.payload) === null) continue;
    const [latest] = await api("GET", `/deployments/${deployment.id}/statuses?per_page=1`);
    if (latest?.state === "success") await setStatus(api, deployment.id, "inactive", "Replaced");
  }
}

const steps = { start, build, "roll-out": rollOut, finish };
const step = steps[process.argv[2] as keyof typeof steps];
if (!step) throw new Error(`The steps are ${Object.keys(steps).join(", ")}`);
await step();
