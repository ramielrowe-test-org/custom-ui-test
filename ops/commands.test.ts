import assert from "node:assert/strict";
import { test } from "node:test";
import { readCommand } from "./commands.ts";

test("reads the commands", () => {
  const all = ["frontend", "backend", "worker"];
  assert.deepEqual(readCommand("/deploy staging"), { action: "deploy", environment: "staging", services: all, takeOver: false });
  assert.deepEqual(readCommand("/deploy staging frontend,backend")?.services, ["frontend", "backend"]);
  assert.deepEqual(readCommand("  /deploy staging worker, Frontend --take-over\r\nthanks!"), {
    action: "deploy",
    environment: "staging",
    services: ["frontend", "worker"],
    takeOver: true,
  });
  assert.deepEqual(readCommand("/return staging"), { action: "return", environment: "staging", services: all, takeOver: false });
});

test("leaves other comments alone", () => {
  for (const comment of ["", "Nice", "Please /deploy staging", "/deployment staging", "> /deploy staging"]) {
    assert.equal(readCommand(comment), null, comment);
  }
});

test("says what is wrong with a command", () => {
  assert.throws(() => readCommand("/deploy"), /Name an environment/);
  assert.throws(() => readCommand("/deploy moon"), /Name an environment/);
  assert.throws(() => readCommand("/deploy staging database"), /"database" is no service/);
  assert.throws(() => readCommand("/deploy staging --force"), /"--force" is no option/);
});
