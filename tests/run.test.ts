import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, test } from "node:test";
import known from "../shared/catalog.json" with { type: "json" };
import { COLLECTIONS } from "../shared/config.ts";
import { readCollection, readDetails } from "../shared/report.ts";
import { catalog } from "./catalog.ts";
import { chosen, collections, run } from "./run.ts";
import type { Addresses } from "./suite.ts";

test("every collection has tests with different names", () => {
  assert.deepEqual(Object.keys(collections), COLLECTIONS.map(({ id }) => id));
  for (const { id } of COLLECTIONS) {
    assert.equal(collections[id].id, id);
    const titles = collections[id].tests.map(({ title }) => title);
    assert.ok(titles.length > 0);
    assert.equal(new Set(titles).size, titles.length);
    assert.ok(chosen(id, { level: "critical", match: "" }).length > 0, `${id} has no critical test`);
  }
});

test("the plugin knows all tests", () => {
  // If this fails, run `npm run catalog`.
  assert.deepEqual(known, catalog);
});

test("the options choose tests", () => {
  const titles = (level: "critical" | "full", match: string) => chosen("checkout", { level, match }).map(({ test }) => test.title);
  assert.deepEqual(titles("full", "SHIPS"), ["ships for free from 50 euros"]);
  assert.deepEqual(titles("critical", "empty cart"), []);
});

test("records failures and tries again", async () => {
  // Fails every other time.
  let requests = 0;
  const server = createServer((_request, response) => {
    response.writeHead(requests++ % 2 ? 404 : 500, { "content-type": "application/json" });
    response.end('{"error":"Not found"}');
  }).listen(0, "127.0.0.1");
  after(() => server.close());
  await new Promise((done) => server.once("listening", done));
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const addresses: Addresses = { frontend: address, backend: address, worker: address };
  const options = { collections: [], level: "full", match: "gives JSON", retries: 0, timeLimit: 400 } as const;

  const failed = await run("smoke", addresses, { ...options, collections: [] });
  const [result] = readCollection(failed.summary).tests;
  assert.equal(result?.status, "failed");
  assert.equal(result?.error, "Expected 404, but got 500");
  const details = readDetails(failed.details[0]);
  assert.equal(details.id, result?.id);
  assert.match(details.attempts[0]?.error?.at ?? "", /^tests\/collections\/smoke\.ts:\d+/);
  assert.equal(details.attempts[0]?.requests[0]?.status, 500);

  requests = 0;
  const flaky = await run("smoke", addresses, { ...options, collections: [], retries: 1 });
  assert.equal(flaky.summary.tests[0]?.status, "flaky");
  assert.equal(flaky.summary.tests[0]?.attempts, 2);
});
