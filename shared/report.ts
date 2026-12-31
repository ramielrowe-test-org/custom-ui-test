// The report of a test run, in the artifact `test-report`: `summary.json`, and `details/<id>.json` for each test.
//
// It names collections and services as text. The page only shows them, and should do so after one is removed too.

import { checkFormat, flag, list, number, object, oneOf, orNull, text } from "./checks.ts";
import { COLLECTIONS, type CollectionId, ENVIRONMENTS, type EnvironmentName, LEVELS, type Level, SERVICES, type Service } from "./config.ts";
import { type Release, readRelease } from "./deployments.ts";

export const STATUSES = ["passed", "flaky", "failed", "skipped"] as const;
/** `flaky` is a test that failed first and then passed. */
export type TestStatus = (typeof STATUSES)[number];

export interface Options {
  collections: string[];
  level: Level;
  /** Runs only tests with this text in their name. */
  match: string;
  retries: number;
  /** In milliseconds, for the collection `speed`. */
  timeLimit: number;
}

export interface TestSummary {
  /** Such as `checkout-3`. */
  id: string;
  title: string;
  status: TestStatus;
  critical: boolean;
  service: string;
  milliseconds: number;
  attempts: number;
  /** Why it failed, in one line. */
  error: string | null;
}

export interface CollectionSummary {
  id: string;
  milliseconds: number;
  tests: TestSummary[];
}

/** What ran when the tests started, with the ID of each deployment. */
export type Tested = { [Name in Service]?: Release & { deploymentId: number } };

/** Counts for the whole artifact, so the files with details have no number of their own. */
export const REPORT_FORMAT = 1;

export interface Report {
  format: typeof REPORT_FORMAT;
  environment: EnvironmentName;
  requestedBy: string;
  note: string;
  options: Options;
  startedAt: string;
  finishedAt: string;
  tested: Tested;
  collections: CollectionSummary[];
}

export interface Step {
  title: string;
  milliseconds: number;
  failed: boolean;
}

export interface Sent {
  service: string;
  method: string;
  path: string;
  /** Null when there was no answer. */
  status: number | null;
  milliseconds: number;
}

export interface Failure {
  message: string;
  expected: string | null;
  actual: string | null;
  /** Where in the test it failed. */
  at: string | null;
}

export interface Attempt {
  milliseconds: number;
  steps: Step[];
  requests: Sent[];
  error: Failure | null;
}

export interface TestDetails {
  id: string;
  attempts: Attempt[];
}

/** What the job of a collection says while it runs, as the live data `tests`. */
export interface Progress {
  collection: CollectionId;
  total: number;
  done: number;
  failed: number;
  /** The name of the test that is running. */
  current: string | null;
}

const ids = COLLECTIONS.map(({ id }) => id);

export function readOptions(data: unknown): Options {
  const options = object(data, "options");
  return {
    collections: list(options.collections, (id) => text(id), "collections"),
    level: oneOf(options.level, LEVELS, "level"),
    match: text(options.match, "match"),
    retries: number(options.retries, "retries"),
    timeLimit: number(options.timeLimit, "timeLimit"),
  };
}

export function readTested(data: unknown): Tested {
  const given = object(data, "tested");
  const tested: Tested = {};
  for (const service of SERVICES) {
    if (given[service] === undefined) continue;
    const deploymentId = number(object(given[service]).deploymentId, "deploymentId");
    tested[service] = { ...readRelease(given[service]), deploymentId };
  }
  return tested;
}

export function readCollection(data: unknown): CollectionSummary {
  const collection = object(data, "A collection");
  return {
    id: text(collection.id, "id"),
    milliseconds: number(collection.milliseconds, "milliseconds"),
    tests: list(collection.tests, (data) => {
      const test = object(data, "A test");
      return {
        id: text(test.id, "id"),
        title: text(test.title, "title"),
        status: oneOf(test.status, STATUSES, "status"),
        critical: flag(test.critical, "critical"),
        service: text(test.service, "service"),
        milliseconds: number(test.milliseconds, "milliseconds"),
        attempts: number(test.attempts, "attempts"),
        error: orNull(test.error, text),
      };
    }, "tests"),
  };
}

export function readReport(data: unknown): Report {
  const report = object(data, "The report");
  checkFormat(report, REPORT_FORMAT, "The report");
  return {
    format: REPORT_FORMAT,
    environment: oneOf(report.environment, ENVIRONMENTS, "environment"),
    requestedBy: text(report.requestedBy, "requestedBy"),
    note: text(report.note, "note"),
    options: readOptions(report.options),
    startedAt: text(report.startedAt, "startedAt"),
    finishedAt: text(report.finishedAt, "finishedAt"),
    tested: readTested(report.tested),
    collections: list(report.collections, readCollection, "collections"),
  };
}

export function readDetails(data: unknown): TestDetails {
  const details = object(data, "The details");
  return {
    id: text(details.id, "id"),
    attempts: list(details.attempts, (data) => {
      const attempt = object(data, "An attempt");
      return {
        milliseconds: number(attempt.milliseconds, "milliseconds"),
        steps: list(attempt.steps, (data) => {
          const step = object(data, "A step");
          return { title: text(step.title), milliseconds: number(step.milliseconds), failed: flag(step.failed) };
        }, "steps"),
        requests: list(attempt.requests, (data) => {
          const sent = object(data, "A request");
          return {
            service: text(sent.service, "service"),
            method: text(sent.method),
            path: text(sent.path),
            status: orNull(sent.status, number),
            milliseconds: number(sent.milliseconds),
          };
        }, "requests"),
        error: orNull(attempt.error, (data) => {
          const error = object(data, "error");
          return {
            message: text(error.message, "message"),
            expected: orNull(error.expected, text),
            actual: orNull(error.actual, text),
            at: orNull(error.at, text),
          };
        }),
      };
    }, "attempts"),
  };
}

export function readProgress(data: unknown): Progress {
  const progress = object(data, "The progress");
  return {
    collection: oneOf(progress.collection, ids, "collection"),
    total: number(progress.total, "total"),
    done: number(progress.done, "done"),
    failed: number(progress.failed, "failed"),
    current: orNull(progress.current, text),
  };
}

/** Collections that should have run, but whose job ended without results. */
export const missingFrom = ({ options, collections }: Report): string[] =>
  options.collections.filter((id) => !collections.some((each) => each.id === id));

export type Totals = Record<TestStatus, number> & { all: number };

export function count(collections: readonly CollectionSummary[]): Totals {
  const totals: Totals = { all: 0, passed: 0, flaky: 0, failed: 0, skipped: 0 };
  for (const { tests } of collections) {
    for (const { status } of tests) {
      totals[status]++;
      totals.all++;
    }
  }
  return totals;
}
