import assert from "node:assert/strict";
import { test } from "node:test";
import { SERVICES, type Service } from "./config.ts";
import { decide, ownerOf, ownersOf, PLAN_FORMAT, type PlannedTarget, readPlan, readRunTitle, type Release, RELEASE_FORMAT, serviceOf, type Request, type Running, type Source, whyOutdated } from "./deployments.ts";

const MAIN: Source = { type: "main" };
const pr = (number: number): Source => ({ type: "pull_request", number, title: `Change ${number}`, branch: `b${number}` });

const release = (service: Service, source: Source): Release => ({
  format: RELEASE_FORMAT,
  service,
  version: "1.0.0",
  sha: "a".repeat(40),
  message: "Change",
  source,
  requestedBy: "sam",
  note: "",
});
const running = (frontend: Source, backend: Source, worker: Source): Running => ({
  frontend: release("frontend", frontend),
  backend: release("backend", backend),
  worker: release("worker", worker),
});
const ask = (changes: Partial<Request>) =>
  decide({
    environment: "staging",
    services: SERVICES,
    source: MAIN,
    sha: "new",
    mainSha: "main",
    running: running(MAIN, MAIN, MAIN),
    onBehalfOf: null,
    takeOver: false,
    ...changes,
  });
const short = (decision: ReturnType<typeof decide>) =>
  decision.ok ? decision.targets.map(({ service, sha, source }) => `${service} ${sha} ${source.type === "main" ? "main" : source.number}`) : decision.reason;

test("a pull request gets an environment that nobody has", () => {
  const decision = ask({ source: pr(1), onBehalfOf: 1, services: ["frontend"] });
  assert.deepEqual(short(decision), ["frontend new 1"]);
  assert.equal(decision.ok && decision.owner?.number, 1);
  assert.equal(ask({ source: pr(1), running: {}, services: ["worker"] }).ok, true);
});

test("the pull request that has an environment can deploy again and give it back", () => {
  const now = running(pr(1), pr(1), MAIN);
  assert.equal(ask({ source: pr(1), onBehalfOf: 1, running: now }).ok, true);
  const decision = ask({ onBehalfOf: 1, running: now });
  assert.equal(decision.ok && decision.owner, null);
});

test("others have to take it over", () => {
  const now = running(pr(1), pr(1), MAIN);
  for (const request of [{ source: pr(2), onBehalfOf: 2 }, { onBehalfOf: 2 }, {}]) {
    const decision = ask({ ...request, running: now });
    assert.deepEqual(decision, { ok: false, reason: "PR #1 has staging at the moment", takeOverHelps: true });
  }
});

test("two pull requests never share an environment", () => {
  const now = running(pr(1), pr(1), MAIN);
  const decision = ask({ source: pr(2), onBehalfOf: 2, services: ["frontend"], takeOver: true, running: now });
  assert.deepEqual(short(decision), ["frontend new 2", "backend main main"]);
  assert.equal(decision.ok && decision.owner?.number, 2);
});

test("a takeover that worked only in part can go on from either side", () => {
  const now: Request["running"] = running(pr(1), pr(2), pr(2));
  assert.deepEqual(short(ask({ source: pr(2), onBehalfOf: 2, services: ["frontend"], running: now })), ["frontend new 2"]);
  assert.equal(ask({ onBehalfOf: 2, running: now }).ok, true);
  assert.equal(ask({ source: pr(3), onBehalfOf: 3, running: now }).ok, false);
  const latest = { ...now, worker: { ...release("worker", pr(2)), deploymentId: 9 } };
  assert.equal(ownerOf(latest)?.number, 2);
  assert.deepEqual(ownersOf(latest).map(({ number }) => number), [2, 1]);
});

test("a job that runs again does not get in the way of others", () => {
  const deployed = (service: Service, source: Source, deploymentId: number) => ({ ...release(service, source), deploymentId });
  const plan = (service: Service, source: Source, from: number): PlannedTarget => ({
    service,
    sha: "new",
    source,
    why: "requested",
    version: "1",
    message: "",
    from: { deploymentId: from, sha: "old", version: "1", source: MAIN },
  });
  const targets = [plan("frontend", pr(1), 1), plan("worker", pr(1), 2)] as const;
  const worker = targets[1];
  const before = { frontend: deployed("frontend", MAIN, 1), worker: deployed("worker", MAIN, 2) };
  assert.equal(whyOutdated(worker, targets, before), null);
  // The other job of the same run was faster.
  assert.equal(whyOutdated(worker, targets, { ...before, frontend: deployed("frontend", pr(1), 3) }), null);
  assert.match(String(whyOutdated(worker, targets, { ...before, frontend: deployed("frontend", pr(2), 4) })), /PR #2 has/);
  assert.match(String(whyOutdated(worker, targets, { ...before, backend: deployed("backend", pr(2), 4) })), /PR #2 has/);
  assert.match(String(whyOutdated(worker, targets, { ...before, worker: deployed("worker", MAIN, 5) })), /came first/);
  // While a pull request takes over, the services of the other one are still there.
  const takeover = [plan("frontend", pr(2), 6), plan("worker", MAIN, 7)] as const;
  const old = { frontend: deployed("frontend", pr(1), 6), worker: deployed("worker", pr(1), 7) };
  assert.equal(whyOutdated(takeover[0], takeover, old), null);
});

test("one service can go back to main while the pull request keeps the others", () => {
  const decision = ask({ services: ["frontend"], takeOver: true, running: running(pr(1), pr(1), MAIN) });
  assert.deepEqual(short(decision), ["frontend new main"]);
  assert.equal(decision.ok && decision.owner?.number, 1);
});

test("production takes only main", () => {
  assert.match(String(short(ask({ environment: "production", source: pr(1), onBehalfOf: 1, takeOver: true }))), /Only commits on main/);
  assert.equal(ask({ environment: "production" }).ok, true);
  assert.equal(ask({ services: [] }).ok, false);
});

test("ignores deployments of others", () => {
  for (const other of [null, {}, "by hand", { service: "database" }, { service: 1 }]) assert.equal(serviceOf(other), null);
  // Whatever the rest looks like.
  assert.equal(serviceOf({ format: 99, service: "worker" }), "worker");
  assert.equal(ownerOf(running(MAIN, MAIN, pr(3)))?.number, 3);
});

test("a plan survives a file", () => {
  const plan = {
    format: PLAN_FORMAT,
    environment: "staging",
    services: ["frontend"],
    requestedBy: "sam",
    note: "",
    source: pr(1),
    refused: null,
    targets: [{ service: "frontend", sha: "a", source: pr(1), why: "requested", version: "1", message: "m", from: null }],
  };
  assert.deepEqual(readPlan(JSON.parse(JSON.stringify(plan))), plan);
  assert.throws(() => readPlan({ ...plan, environment: "moon" }));
});

test("reads the names of runs", () => {
  assert.deepEqual(readRunTitle("Deploy PR #12 to staging: frontend,backend"), {
    kind: "deploy",
    environment: "staging",
    what: "PR #12",
    details: "frontend,backend",
  });
  assert.equal(readRunTitle("Deploy 45eb75d to production: all")?.what, "45eb75d");
  assert.equal(readRunTitle("Test production: smoke")?.environment, "production");
  assert.equal(readRunTitle("Deploy"), null);
});
