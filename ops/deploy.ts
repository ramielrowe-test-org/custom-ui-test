// The steps of a deploy job. There are no servers, so it only pretends to roll out. The deployment that it creates
// on GitHub is real, and says what is in the environment.

import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { oneOf, text } from "../shared/checks.ts";
import { ENVIRONMENTS, LIVE_DATA } from "../shared/config.ts";
import { nameOf, type Phase, PLAN_FORMAT, type PlannedTarget, RELEASE_FORMAT, type Release, readPlan, serviceOf, Unreadable, whyOutdated } from "../shared/deployments.ts";
import { type Api, complain, connect, env, readRunning, requester, runUrl, setOutput } from "./github.ts";

const environment = oneOf(env("ENVIRONMENT"), ENVIRONMENTS, "environment");
const [target] = readTargets([JSON.parse(env("TARGET"))]) as [PlannedTarget];
const { service } = target;

/** The same check as for a whole plan. */
function readTargets(targets: unknown): PlannedTarget[] {
  const rest = { services: [], requestedBy: "", note: "", source: { type: "main" } };
  return readPlan({ format: PLAN_FORMAT, environment, ...rest, targets }).targets;
}

/** Shows in the app how far this is. Without the app, nothing happens. */
async function report(phase: string, done: number, total: number) {
  const value: Phase = { service, phase, done, total };
  await promisify(execFile)("live-data", ["set", LIVE_DATA.deploy, JSON.stringify(value)]).catch(() => {});
}

/** `log` is the job that made the deployment, and this one if nothing is given. */
async function setStatus(api: Api, id: string | number, state: string, description: string, log?: string) {
  await api("POST", `/deployments/${id}/statuses`, {
    state,
    description: description.slice(0, 140),
    log_url: log ?? `${runUrl()}/job/${text(process.env.JOB_ID, "JOB_ID")}`,
    // The services share the environment, so `finish` marks only the earlier ones of this service.
    auto_inactive: false,
  });
}

/** Someone can run a failed job again much later, and then the plan does not run again. */
async function outdated(api: Api): Promise<string | null> {
  const reason = whyOutdated(target, readTargets(JSON.parse(env("TARGETS"))), await readRunning(api, environment));
  if (reason || target.source.type === "main") return reason;
  const { state } = await api("GET", `/pulls/${target.source.number}`);
  return state === "open" ? null : `${nameOf(target.source)} is closed`;
}

async function start() {
  const api = connect();
  const problem = await outdated(api).catch((error) => {
    if (error instanceof Unreadable) return error.message;
    throw error;
  });
  if (problem) {
    complain(`${problem}. Start a new deployment`);
    process.exit(1);
  }
  const { sha, version, message, source } = target;
  const payload: Release = { format: RELEASE_FORMAT, service, version, sha, message, source, requestedBy: requester(), note: env("NOTE").slice(0, 500) };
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
    if (String(deployment.id) === id || serviceOf(deployment.payload) !== service) continue;
    const [latest] = await api("GET", `/deployments/${deployment.id}/statuses?per_page=1`);
    if (latest?.state === "success") {
      await setStatus(api, deployment.id, "inactive", "Replaced", latest.log_url || undefined);
    }
  }
}

const steps = { start, build, "roll-out": rollOut, finish };
const step = steps[process.argv[2] as keyof typeof steps];
if (!step) throw new Error(`The steps are ${Object.keys(steps).join(", ")}`);
await step();
