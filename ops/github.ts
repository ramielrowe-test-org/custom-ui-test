// The parts of GitHub's API that the workflows use.

import { appendFileSync } from "node:fs";
import { SERVICES, type EnvironmentName } from "../shared/config.ts";
import { readRelease, type Release, type Running, serviceOf } from "../shared/deployments.ts";

/** An environment variable that has to be there. It can be empty, because inputs can be. */
export function env(name: string): string {
  const value = process.env[name];
  if (value === undefined) throw new Error(`The environment variable ${name} is missing`);
  return value;
}

export class GitHubError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// biome-ignore lint/suspicious/noExplicitAny: GitHub's answers are used right where they arrive
type Json = any;

export type Api = (method: string, path: string, body?: unknown) => Promise<Json>;

/** Calls the API about this repo. `path` comes after the name of the repo. */
export function connect(): Api {
  const base = `${process.env.GITHUB_API_URL ?? "https://api.github.com"}/repos/${env("GITHUB_REPOSITORY")}`;
  const token = env("GH_TOKEN");
  return async (method, path, body) => {
    const response = await fetch(base + path, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new GitHubError(response.status, `GitHub answered ${response.status} to ${method} ${path}: ${text.slice(0, 300)}`);
    }
    return text ? JSON.parse(text) : null;
  };
}

/** A newer version of these scripts wrote it, or something else is wrong with it. */
export class Unreadable extends Error {}

export type RunningNow = Running<Release & { deploymentId: number }>;

/**
 * Finds what runs in an environment: the newest successful deployment of each service. Stops when it cannot read that
 * one, because the one before is not what runs.
 */
export async function readRunning(api: Api, environment: EnvironmentName): Promise<RunningNow> {
  const running: RunningNow = {};
  for (let page = 1; page <= 20; page++) {
    const deployments = await api("GET", `/deployments?environment=${environment}&per_page=100&page=${page}`);
    for (const { id, payload } of deployments) {
      const service = serviceOf(payload);
      if (!service || running[service]) continue;
      const [latest] = await api("GET", `/deployments/${id}/statuses?per_page=1`);
      if (latest?.state !== "success") continue;
      try {
        running[service] = { ...readRelease(payload), deploymentId: id };
      } catch (cause) {
        throw new Unreadable(`Deployment ${id} of ${service} cannot be read. ${(cause as Error).message}`, { cause });
      }
      if (SERVICES.every((service) => running[service])) return running;
    }
    if (deployments.length < 100) break;
  }
  return running;
}

/** Hands a value to later steps and jobs. */
export function setOutput(name: string, value: unknown): void {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  if (/[\r\n]/.test(text)) throw new Error(`The output ${name} has several lines`);
  appendFileSync(env("GITHUB_OUTPUT"), `${name}=${text}\n`);
}

/** Text that people wrote, for a page or a comment in Markdown. It can neither format nor mention anyone. */
export const plain = (text: string): string =>
  text.replace(/\s+/g, " ").replace(/[\\`*_{}[\]()#+\-.!|<>~@&]/g, (each) => `&#${each.charCodeAt(0)};`);

/** Shows a problem on the page of the run. */
export const complain = (message: string): void =>
  console.log(`::error::${message.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A")}`);

export const runUrl = (): string =>
  `${env("GITHUB_SERVER_URL")}/${env("GITHUB_REPOSITORY")}/actions/runs/${env("GITHUB_RUN_ID")}`;

/** The person behind a run. Only this repo's own workflows can name someone else. */
export function requester(): string {
  const actor = env("GITHUB_TRIGGERING_ACTOR");
  return actor === "github-actions[bot]" ? env("REQUESTED_BY") || actor : actor;
}
