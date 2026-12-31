import assert from "node:assert/strict";
import { test } from "node:test";
import { updateComment } from "./comments.ts";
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

test("finds the newest successful deployment of each service", async () => {
  const deployments = [
    { id: 6, payload: {} },
    { id: 5, payload: release("frontend", "e") },
    { id: 4, payload: release("backend", "d") },
    { id: 3, payload: release("frontend", "c") },
    { id: 2, payload: release("backend", "b") },
    { id: 1, payload: "by hand" },
  ];
  const states: Record<string, string | undefined> = { 5: "failure", 4: "success", 3: "success", 2: "inactive" };
  const api: Api = async (_method, path) => {
    const id = /^\/deployments\/(\d+)\/statuses/.exec(path)?.[1];
    if (!id) return path.includes("&page=1") ? deployments : [];
    return states[id] ? [{ state: states[id] }] : [];
  };
  const running = await readRunning(api, "staging");
  assert.equal(running.frontend?.deploymentId, 3);
  assert.equal(running.backend?.deploymentId, 4);
  assert.equal(running.worker, undefined);
});

test("changes only comments of its own", async () => {
  const change = async (login: string, body: string) => {
    let changed = false;
    await updateComment(
      async (method) => {
        if (method === "PATCH") changed = true;
        return { user: { login }, body };
      },
      "5",
      "Done",
    );
    return changed;
  };
  assert.equal(await change("github-actions[bot]", "Hello\n\n<!-- shop-deployments -->"), true);
  await assert.rejects(change("sam", "Hello\n\n<!-- shop-deployments -->"));
  await assert.rejects(change("github-actions[bot]", "Something else"));
});

test("text from people cannot format or mention", () => {
  assert.doesNotMatch(plain("@acme/team [x](http://x) <b> |\n# `a`"), /[@[\]()<>|`\n]/);
});
