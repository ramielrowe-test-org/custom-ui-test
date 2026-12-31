// The tests are made with this. `run.ts` runs them.

import { AssertionError } from "node:assert";
import { inspect } from "node:util";
import type { CollectionId, Service } from "../shared/config.ts";
import type { Attempt, Failure, Options, Sent, Step } from "../shared/report.ts";

/** An answer whose body was read. */
export interface Answer {
  status: number;
  milliseconds: number;
  text: string;
  /** The body as JSON. Tests look into it freely, and a wrong guess fails the test. */
  // biome-ignore lint/suspicious/noExplicitAny: see above
  json: any;
}

export interface Client {
  get: (path: string) => Promise<Answer>;
  post: (path: string, body?: unknown) => Promise<Answer>;
}

export interface Tools {
  frontend: Client;
  backend: Client;
  worker: Client;
  options: Options;
  /** Names a part of the test. The report shows how long each one took. */
  step: <T>(title: string, run: () => Promise<T>) => Promise<T>;
}

export interface Test {
  title: string;
  service: Service;
  critical: boolean;
  run: (tools: Tools) => Promise<void>;
}

export interface TestOptions {
  /** The service that the test is about. */
  service: Service;
  /** Whether the shop is unusable without this. */
  critical?: boolean;
}

export interface TestCollection {
  id: CollectionId;
  tests: Test[];
}

export function collection(
  id: CollectionId,
  describe: (test: (title: string, options: TestOptions, run: Test["run"]) => void) => void,
): TestCollection {
  const tests: Test[] = [];
  describe((title, { service, critical = false }, run) => tests.push({ title, service, critical, run }));
  return { id, tests };
}

export type Addresses = Record<Service, string>;

const show = (value: unknown) => (typeof value === "string" ? value : inspect(value, { depth: 4 })).slice(0, 2000);

const short = (value: unknown) => {
  const text = inspect(value, { breakLength: Number.POSITIVE_INFINITY });
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
};

function describeFailure(error: unknown): Failure {
  const real = error instanceof Error ? error : new Error(String(error));
  const at = real.stack?.split("\n").find((line) => line.includes("/tests/collections/"));
  const compares = real instanceof AssertionError && !["==", "fail"].includes(real.operator);
  // Node's own messages say little without the lines that follow.
  const message =
    compares && real.generatedMessage
      ? /match/i.test(real.operator)
        ? `The text ${/not/i.test(real.operator) ? "matches" : "does not match"} ${short(real.expected)}`
        : `Expected ${short(real.expected)}, but got ${short(real.actual)}`
      : real.message.split("\n")[0]?.slice(0, 500);
  return {
    message: message || "The test failed",
    expected: compares ? show(real.expected) : null,
    actual: compares ? show(real.actual) : null,
    at: at?.replace(/^.*\/(tests\/collections\/[^)]+).*$/, "$1") ?? null,
  };
}

/** Longer than any test needs. */
const TIME_LIMIT = 15_000;

/** Runs a test once, and records what it did. */
export async function attempt(test: Test, addresses: Addresses, options: Options): Promise<Attempt> {
  const steps: Step[] = [];
  const requests: Sent[] = [];
  const signal = AbortSignal.timeout(TIME_LIMIT);

  const client = (service: Service): Client => {
    const send = async (method: string, path: string, body?: unknown): Promise<Answer> => {
      const sent: Sent = { service, method, path, status: null, milliseconds: 0 };
      requests.push(sent);
      const start = performance.now();
      try {
        const response = await fetch(addresses[service] + path, {
          method,
          signal,
          ...(body !== undefined && {
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
        });
        const text = await response.text();
        sent.status = response.status;
        sent.milliseconds = Math.round(performance.now() - start);
        const isJson = response.headers.get("content-type")?.startsWith("application/json");
        return { status: response.status, milliseconds: sent.milliseconds, text, json: isJson ? JSON.parse(text) : null };
      } catch (cause) {
        sent.milliseconds = Math.round(performance.now() - start);
        if (signal.aborted) throw new Error(`The test took longer than ${TIME_LIMIT / 1000} seconds`, { cause });
        throw new Error(`The ${service} did not answer ${method} ${path}`, { cause });
      }
    };
    return { get: (path) => send("GET", path), post: (path, body = {}) => send("POST", path, body) };
  };

  const step: Tools["step"] = async (title, run) => {
    const start = performance.now();
    const entry: Step = { title, milliseconds: 0, failed: true };
    steps.push(entry);
    try {
      const result = await run();
      entry.failed = false;
      return result;
    } finally {
      entry.milliseconds = Math.round(performance.now() - start);
    }
  };

  const start = performance.now();
  let error: Failure | null = null;
  try {
    const clients = { frontend: client("frontend"), backend: client("backend"), worker: client("worker") };
    await test.run({ ...clients, options, step });
  } catch (cause) {
    error = describeFailure(cause);
  }
  return { milliseconds: Math.round(performance.now() - start), steps, requests, error };
}
