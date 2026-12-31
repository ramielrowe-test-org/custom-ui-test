// The first job of the workflow `test-suite`. It checks the options, and finds out what to test.

import { mkdirSync, writeFileSync } from "node:fs";
import { oneOf } from "../shared/checks.ts";
import { COLLECTIONS, type CollectionId, ENVIRONMENTS, LEVELS, MAX_RETRIES } from "../shared/config.ts";
import { type Options, REPORT_FORMAT } from "../shared/report.ts";
import { chosen } from "../tests/run.ts";
import { complain, connect, env, readRunning, requester, setOutput } from "./github.ts";

function wholeNumber(name: string, min: number, max: number): number {
  const value = Number(env(name));
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name.toLowerCase()} has to be a whole number from ${min} to ${max}`);
  }
  return value;
}

function readOptions(): Omit<Options, "collections"> & { collections: CollectionId[] } {
  const ids = COLLECTIONS.map(({ id }) => id);
  const names = env("COLLECTIONS").toLowerCase().split(/[\s,]+/).filter(Boolean);
  const wanted = names.length === 0 || names.includes("all") ? ids : names.map((name) => oneOf(name, ids, "Each collection"));
  return {
    collections: ids.filter((id) => wanted.includes(id)),
    level: oneOf(env("LEVEL"), LEVELS, "level"),
    match: env("MATCH").trim().slice(0, 100),
    retries: wholeNumber("RETRIES", 0, MAX_RETRIES),
    timeLimit: wholeNumber("TIME_LIMIT", 1, 10_000),
  };
}

try {
  const environment = oneOf(env("ENVIRONMENT"), ENVIRONMENTS, "environment");
  const options = readOptions();
  const collections = options.collections.filter((id) => chosen(id, options).length > 0);
  if (collections.length === 0) throw new Error("No test fits these options");
  const tested = await readRunning(connect(), environment);
  if (Object.keys(tested).length === 0) throw new Error(`Nothing is deployed to ${environment} yet`);
  const plan = {
    format: REPORT_FORMAT,
    environment,
    requestedBy: requester(),
    note: env("NOTE").slice(0, 500),
    options: { ...options, collections },
    startedAt: new Date().toISOString(),
    tested,
  };
  mkdirSync("out", { recursive: true });
  writeFileSync("out/plan.json", JSON.stringify(plan, null, 2));
  setOutput("collections", collections);
} catch (error) {
  complain((error as Error).message);
  process.exitCode = 1;
}
