// Reads what the workflows really wrote at some time. GitHub still has such data, so all of it has to stay readable.
// Never change a sample. After a change to what the workflows write, add one.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { NewerFormat } from "./checks.ts";
import { PLAN_FORMAT, readPlan, readRelease, RELEASE_FORMAT, serviceOf } from "./deployments.ts";
import { count, missingFrom, readDetails, readReport, REPORT_FORMAT } from "./report.ts";

const folder = new URL("samples/", import.meta.url);
const sample = (path: string) => JSON.parse(readFileSync(new URL(path, folder), "utf8"));
const readers = { release: readRelease, plan: readPlan, report: readReport, details: readDetails };

test("reads every sample", () => {
  assert.deepEqual(readdirSync(folder).sort(), Object.keys(readers).sort());
  for (const [kind, read] of Object.entries(readers)) {
    for (const name of readdirSync(new URL(kind, folder))) {
      assert.doesNotThrow(() => read(sample(`${kind}/${name}`)), `${kind}/${name}`);
    }
  }
});

test("the samples still mean the same", () => {
  assert.equal(readRelease(sample("release/main.json")).sha, "3c9d731ee84e95e9c3d73f168305e893373a05dd");
  const { service, source } = readRelease(sample("release/pull-request.json"));
  assert.deepEqual([service, source.type === "pull_request" && source.number], ["backend", 7]);
  assert.match(readPlan(sample("plan/refused.json")).refused ?? "", /^Only commits on main/);
  const { targets } = readPlan(sample("plan/takeover.json"));
  assert.deepEqual(targets.map(({ service, why }) => `${service} ${why}`), ["frontend returned", "backend requested", "worker returned"]);
  const report = readReport(sample("report/failed.json"));
  assert.deepEqual([count(report.collections).failed, missingFrom(report)], [1, []]);
  assert.equal(report.tested.backend?.version, "1.5.0");
  assert.equal(readDetails(sample("details/failed.json")).attempts.length, 2);
});

test("says when data is too new, whatever the rest looks like", () => {
  assert.throws(() => readRelease({ format: RELEASE_FORMAT + 1 }), NewerFormat);
  assert.throws(() => readPlan({ format: PLAN_FORMAT + 1 }), NewerFormat);
  assert.throws(() => readReport({ format: REPORT_FORMAT + 1 }), NewerFormat);
  assert.equal(serviceOf({ ...sample("release/main.json"), format: RELEASE_FORMAT + 1 }), "frontend");
});

test("ignores fields that it does not know", () => {
  const release = sample("release/main.json");
  assert.deepEqual(readRelease({ ...release, region: "eu" }), readRelease(release));
});

test("shows a report with collections and services that are gone", () => {
  const report = sample("report/failed.json");
  report.options.collections[0] = "search";
  report.collections[0].id = "search";
  report.collections[0].tests[0].service = "finder";
  const read = readReport(report);
  assert.equal(read.collections[0]?.tests[0]?.service, "finder");
  assert.deepEqual(missingFrom(read), []);
});
