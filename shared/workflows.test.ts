import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ARTIFACTS, DEPLOY_INPUTS, DEPLOY_STEPS, deployJob, ENVIRONMENTS, TEST_INPUTS, WORKFLOWS } from "./config.ts";
import { readRunTitle } from "./deployments.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const deploy = read(WORKFLOWS.deploy);
const suite = read(WORKFLOWS.test);

/** The inputs of a workflow, and those that whoever starts it has to give. */
function inputsOf(workflow: string) {
  const part = /\n {4}inputs:\n((?: {6}.*\n)+)/.exec(workflow)?.[1] ?? "";
  const inputs = [...part.matchAll(/^ {6}(\w+):\n((?: {8}.*\n)*)/gm)];
  return {
    names: inputs.map(([, name]) => name),
    required: inputs.filter(([, , rest]) => rest?.includes("required: true")).map(([, name]) => name),
  };
}

test("the workflows have the inputs that the plugin sends", () => {
  assert.deepEqual(inputsOf(deploy).names, [...DEPLOY_INPUTS]);
  assert.deepEqual(inputsOf(suite).names, [...TEST_INPUTS]);
});

test("a new input is optional, because an app from before does not send it", () => {
  assert.deepEqual(inputsOf(deploy).required, ["environment"]);
  assert.deepEqual(inputsOf(suite).required, ["environment"]);
});

test("the workflows have the names that the plugin looks for", () => {
  assert.ok(deploy.includes(`name: ${deployJob("${{ matrix.target.service }}")}\n`));
  for (const step of Object.values(DEPLOY_STEPS)) assert.ok(deploy.includes(`- name: ${step}\n`), step);
  assert.ok(deploy.includes(`name: ${ARTIFACTS.plan.artifact}\n          path: out/${ARTIFACTS.plan.file}\n`));
  assert.ok(suite.includes(`name: ${ARTIFACTS.report.artifact}\n          path: out/report\n`));
  assert.ok(read("ops/test-report.ts").includes(`"out/report/${ARTIFACTS.report.file}"`));
});

test("the names of runs can be read for every environment", () => {
  // As GitHub fills in `run-name`.
  const deployName = /run-name: >-\n\s+(.+)\n\s+(.+)\n/.exec(deploy)?.slice(1).join(" ") ?? "";
  const testName = /run-name: "(.+)"\n/.exec(suite)?.[1] ?? "";
  for (const environment of ENVIRONMENTS) {
    const fill = (name: string, first: string) =>
      name
        .replace(/\$\{\{ inputs\.environment \}\}/, environment)
        .replace(/\$\{\{ inputs\.(services|collections) \}\}/, "all")
        .replace(/\$\{\{ .+? \}\}/, first);
    assert.deepEqual(readRunTitle(fill(deployName, "PR #6")), { kind: "deploy", environment, what: "PR #6", details: "all" });
    assert.deepEqual(readRunTitle(fill(testName, "")), { kind: "test", environment, what: "", details: "all" });
  }
});
