// Runs the script like the workflow does, against a pretend GitHub.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

const HEAD = "b".repeat(40);

interface World {
  permission?: string;
  /** The pull request that has staging. */
  owner?: number;
  /** The format of the deployment on staging. With a newer one, the script has to fail. */
  format?: number;
  runs?: { status: string; display_title: string }[];
}

/** Gives what the script changed, as the end of the path and the body. */
async function play(event: unknown, { permission = "write", owner, format = 1, runs = [] }: World = {}) {
  const changes: [string, Record<string, unknown>][] = [];
  const release = {
    format,
    service: "backend",
    version: "1",
    sha: "a",
    message: "",
    source: { type: "pull_request", number: owner, title: "", branch: "" },
    requestedBy: "sam",
    note: "",
  };
  const answers: [RegExp, unknown][] = [
    [/\/permission$/, { permission }],
    [/\/pulls\/6$/, { head: { sha: HEAD } }],
    [/\/deployments\?.*page=1$/, owner ? [{ id: 1, payload: release }] : []],
    [/\/deployments\/1\/statuses/, [{ state: "success" }]],
    [/\/deploy\.yml\/runs/, { workflow_runs: runs }],
    [/\/reactions$/, {}],
    [/\/issues\/6\/comments$/, { id: 77 }],
    [/\/dispatches$/, {}],
  ];
  const server = createServer(async (request, response) => {
    const parts = [];
    for await (const part of request) parts.push(part);
    const path = request.url ?? "";
    const answer = answers.find(([pattern]) => pattern.test(path));
    if (request.method !== "GET") changes.push([path.split("/").at(-1) ?? "", JSON.parse(Buffer.concat(parts).toString())]);
    response.writeHead(answer ? 200 : 404).end(JSON.stringify(answer?.[1] ?? {}));
  }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const file = join(mkdtempSync(join(tmpdir(), "event-")), "event.json");
  writeFileSync(file, JSON.stringify(event));
  try {
    const run = promisify(execFile)(process.execPath, [join(import.meta.dirname, "pull-request.ts")], {
      env: {
        PATH: process.env.PATH,
        GITHUB_API_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        GITHUB_REPOSITORY: "acme/shop",
        GITHUB_EVENT_PATH: file,
        GH_TOKEN: "x",
        DEFAULT_BRANCH: "main",
      },
    });
    await (format > 1 ? assert.rejects(run) : run);
  } finally {
    server.close();
  }
  return changes;
}

const comment = (body: string) => ({ comment: { id: 5, body, user: { login: "sam" } }, issue: { number: 6 } });
const closed = (merged: boolean) => ({ pull_request: { number: 6, merged }, sender: { login: "sam" } });

test("deploys a pull request", async () => {
  const [reaction, answer, start, ...others] = await play(comment("/deploy staging frontend,backend"));
  assert.deepEqual(reaction, ["reactions", { content: "eyes" }]);
  assert.match(String(answer?.[1].body), /Deploying frontend, backend from bbbbbbb/);
  assert.deepEqual(start?.[1], {
    ref: "main",
    inputs: {
      environment: "staging",
      services: "frontend,backend",
      pull_request: "6",
      commit: HEAD,
      on_behalf_of: "6",
      take_over: "false",
      requested_by: "sam",
      comment_id: "77",
    },
  });
  assert.deepEqual(others, []);
});

test("returns staging to main", async () => {
  const start = (await play(comment("/return staging --take-over"))).at(-1);
  const inputs = start?.[1].inputs as Record<string, string>;
  assert.deepEqual(
    [inputs.pull_request, inputs.commit, inputs.services, inputs.on_behalf_of, inputs.take_over],
    ["", "", "frontend,backend,worker", "6", "true"],
  );
});

test("ignores people without write access", async () => {
  assert.deepEqual(await play(comment("/deploy staging"), { permission: "read" }), []);
});

test("explains what does not work", async () => {
  const [help, ...afterHelp] = await play(comment("/deploy moon"));
  assert.match(String(help?.[1].body), /These commands work here/);
  assert.deepEqual(afterHelp, []);
  const changes = await play(comment("/deploy production"));
  assert.deepEqual(changes.map(([path]) => path), ["reactions", "comments"]);
});

test("takes staging back from a closed pull request", async () => {
  const start = (await play(closed(true), { owner: 6 })).at(-1);
  assert.equal(start?.[0], "dispatches");
  assert.equal((start?.[1].inputs as Record<string, string>).note, "PR #6 is merged");
  const runs = [{ status: "queued", display_title: "Deploy PR #6 to staging: all" }];
  assert.equal((await play(closed(false), { runs })).length, 2);
  assert.deepEqual(await play(closed(false), { owner: 7 }), []);
  assert.deepEqual(await play(closed(false)), []);
});

test("says when it cannot tell whether a closed pull request has staging", async () => {
  const [answer, ...others] = await play(closed(true), { owner: 6, format: 99 });
  assert.match(String(answer?.[1].body), /is merged, but nobody can tell .* `\/return staging`/);
  assert.deepEqual(others, []);
});
