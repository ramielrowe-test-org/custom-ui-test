import assert from "node:assert/strict";
import { test } from "node:test";
import { Unreadable } from "../shared/deployments.ts";
import { change } from "./comments.ts";
import { type Api, plain, readRunning } from "./github.ts";

const release = (service: string, sha: string) => ({
  service,
  version: "1.0.0",
  sha,
  message: "Change",
  source: { type: "main" },
  requestedBy: "sam",
  note: "",
});

/** GitHub with these deployments, and the state of each. */
const pretend =
  (deployments: { id: number; payload: unknown }[], states: Record<string, string | undefined>): Api =>
  async (_method, path) => {
    const id = /^\/deployments\/(\d+)\/statuses/.exec(path)?.[1];
    if (!id) return path.includes("&page=1") ? deployments : [];
    return states[id] ? [{ state: states[id] }] : [];
  };

test("finds the newest successful deployment of each service", async () => {
  const deployments = [
    { id: 6, payload: {} },
    { id: 5, payload: release("frontend", "e") },
    { id: 4, payload: release("backend", "d") },
    { id: 3, payload: release("frontend", "c") },
    { id: 2, payload: release("backend", "b") },
    { id: 1, payload: "by hand" },
  ];
  const api = pretend(deployments, { 5: "failure", 4: "success", 3: "success", 2: "inactive" });
  const running = await readRunning(api, "staging");
  assert.equal(running.frontend?.deploymentId, 3);
  assert.equal(running.backend?.deploymentId, 4);
  assert.equal(running.worker, undefined);
});

test("does not take an older deployment for the live one when it cannot read that", async () => {
  const deployments = [
    { id: 3, payload: { ...release("frontend", "c"), format: 99 } },
    { id: 2, payload: release("frontend", "b") },
    { id: 1, payload: { ...release("frontend", "a"), format: 99 } },
  ];
  await assert.rejects(readRunning(pretend(deployments, { 3: "success", 2: "success" }), "staging"), Unreadable);
  // It does not matter when it never went live, or is no longer live.
  const running = await readRunning(pretend(deployments, { 3: "failure", 2: "success", 1: "success" }), "staging");
  assert.equal(running.frontend?.deploymentId, 2);
});

test("changes only comments of its own", async () => {
  const tryAs = async (login: string, body: string) => {
    let changed = false;
    await change(
      async (method) => {
        if (method === "PATCH") changed = true;
        return { user: { login }, body };
      },
      "5",
      "Done",
    );
    return changed;
  };
  assert.equal(await tryAs("github-actions[bot]", "Hello\n\n<!-- shop-deployments -->"), true);
  await assert.rejects(tryAs("sam", "Hello\n\n<!-- shop-deployments -->"));
  await assert.rejects(tryAs("github-actions[bot]", "Something else"));
});

test("text from people cannot format or mention", () => {
  assert.doesNotMatch(plain("@acme/team [x](http://x) <b> |\n# `a`"), /[@[\]()<>|`\n]/);
});
