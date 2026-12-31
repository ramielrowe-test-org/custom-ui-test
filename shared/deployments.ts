// What is deployed, and what may be deployed next. The workflow decides with it, and the plugin shows the same
// answer before someone starts a deployment.

import { checkFormat, list, number, object, oneOf, orNull, text } from "./checks.ts";
import {
  ENVIRONMENTS,
  type EnvironmentName,
  isEnvironment,
  isService,
  SERVICES,
  type Service,
  TAKES_PULL_REQUESTS,
} from "./config.ts";

/** Where a commit comes from. */
export type Source = { type: "main" } | { type: "pull_request"; number: number; title: string; branch: string };

/** Goes up only when older code would misread a release. See "Formats" in AGENTS.md first. */
export const RELEASE_FORMAT = 1;

/** The payload of a deployment on GitHub. */
export interface Release {
  format: typeof RELEASE_FORMAT;
  /** Stays in this place in every format, because `serviceOf` has to find it. */
  service: Service;
  /** The version in the `package.json` of the service. */
  version: string;
  sha: string;
  /** The first line of the commit's message. */
  message: string;
  source: Source;
  /** A login. */
  requestedBy: string;
  note: string;
}

export function readSource(data: unknown): Source {
  const source = object(data, "source");
  if (source.type === "main") return { type: "main" };
  oneOf(source.type, ["pull_request"], "source.type");
  return {
    type: "pull_request",
    number: number(source.number, "source.number"),
    title: text(source.title, "source.title"),
    branch: text(source.branch, "source.branch"),
  };
}

export function readRelease(data: unknown): Release {
  const release = object(data, "The release");
  checkFormat(release, RELEASE_FORMAT, "The release");
  return {
    format: RELEASE_FORMAT,
    service: oneOf(release.service, SERVICES, "service"),
    version: text(release.version, "version"),
    sha: text(release.sha, "sha"),
    message: text(release.message, "message"),
    source: readSource(release.source),
    requestedBy: text(release.requestedBy, "requestedBy"),
    note: text(release.note, "note"),
  };
}

/**
 * The service that a deployment is about, in any format. Null when something else made the deployment, such as GitHub
 * for a job, and for a service that this version does not have.
 *
 * What names a service is a release, even if `readRelease` cannot read it. To skip that one would show an older version
 * as live, and let someone deploy over it.
 */
export function serviceOf(payload: unknown): Service | null {
  const service = typeof payload === "object" && payload !== null && "service" in payload ? payload.service : null;
  return isService(service) ? service : null;
}

/** What runs in an environment. A service that was never deployed is missing. */
export type Running<T extends Release = Release> = { [Name in Service]?: T };

/** Nobody can say what runs in an environment, because the live deployment of a service cannot be read. */
export class Unreadable extends Error {}

/** Adds a deployment that succeeded. They have to come newest first, so an earlier one of the same service counts. */
export function addRunning<T extends { deploymentId: number }>(running: Running<Release & T>, payload: unknown, facts: T): void {
  const service = serviceOf(payload);
  if (!service || running[service]) return;
  try {
    running[service] = { ...readRelease(payload), ...facts };
  } catch (cause) {
    const why = cause instanceof Error ? cause.message : String(cause);
    throw new Unreadable(`Deployment ${facts.deploymentId} of ${service} cannot be read. ${why}`, { cause });
  }
}

export type PullRequestSource = Extract<Source, { type: "pull_request" }>;

export const sameSource = (a: Source, b: Source): boolean =>
  a.type === "main" ? b.type === "main" : b.type === "pull_request" && a.number === b.number;

export const nameOf = (source: Source): string => (source.type === "main" ? "main" : `PR #${source.number}`);

/**
 * The pull requests whose code runs in an environment, the latest first. There is more than one only when a job
 * failed while one pull request took the environment over from another.
 */
export function ownersOf(running: Running<Release & { deploymentId?: number }>): PullRequestSource[] {
  const owners: PullRequestSource[] = [];
  const latestFirst = Object.values(running).sort((a, b) => (b.deploymentId ?? 0) - (a.deploymentId ?? 0));
  for (const { source } of latestFirst) {
    if (source.type === "pull_request" && !owners.some((owner) => sameSource(owner, source))) owners.push(source);
  }
  return owners;
}

/** The pull request that has an environment. */
export const ownerOf = (running: Running<Release & { deploymentId?: number }>): PullRequestSource | null =>
  ownersOf(running)[0] ?? null;

export interface Request {
  environment: EnvironmentName;
  services: readonly Service[];
  source: Source;
  /** The commit to deploy. */
  sha: string;
  /** The newest commit on `main`, for services that another pull request has to give back. */
  mainSha: string;
  running: Running<Release & { deploymentId?: number }>;
  /** The pull request for which someone asks, also when it gives the environment back to `main`. */
  onBehalfOf: number | null;
  takeOver: boolean;
}

export interface Target {
  service: Service;
  sha: string;
  source: Source;
  /** `returned` when nobody asked for this service, but the pull request that had it lost the environment. */
  why: "requested" | "returned";
}

export type Decision =
  { ok: true; targets: Target[]; owner: PullRequestSource | null } | { ok: false; reason: string; takeOverHelps: boolean };

const no = (reason: string, takeOverHelps = false): Decision => ({ ok: false, reason, takeOverHelps });

export function decide(request: Request): Decision {
  const { environment, services, source, sha, mainSha, running, onBehalfOf, takeOver } = request;
  if (services.length === 0) return no("Choose at least one service");
  if (source.type === "pull_request" && !TAKES_PULL_REQUESTS[environment]) {
    return no(`Only commits on main can go to ${environment}. Merge the pull request first`);
  }
  const owners = ownersOf(running);
  const [owner] = owners;
  if (owner && !takeOver && !owners.some(({ number }) => number === onBehalfOf)) {
    return no(`${nameOf(owner)} has ${environment} at the moment`, true);
  }
  const targets: Target[] = [];
  for (const service of SERVICES) {
    const current = running[service]?.source;
    if (services.includes(service)) {
      targets.push({ service, sha, source, why: "requested" });
    } else if (source.type === "pull_request" && current?.type === "pull_request" && !sameSource(current, source)) {
      // Otherwise, two pull requests would share the environment, and nobody could tell whose fault a problem is.
      targets.push({ service, sha: mainSha, source: { type: "main" }, why: "returned" });
    }
  }
  if (source.type === "pull_request") return { ok: true, targets, owner: source };
  const after = { ...running };
  for (const { service } of targets) delete after[service];
  return { ok: true, targets, owner: ownerOf(after) };
}

/** Says why a part of a plan must not be carried out any more, if something else was deployed since the plan. */
export function whyOutdated(
  target: PlannedTarget,
  targets: readonly PlannedTarget[],
  running: Running<Release & { deploymentId: number }>,
): string | null {
  const isAsPlanned = ({ service, from }: PlannedTarget) => running[service]?.deploymentId === from?.deploymentId;
  if (!isAsPlanned(target)) return `Another deployment of ${target.service} came first`;
  if (target.source.type === "main") return null;
  const rest = { ...running };
  // The plan replaces these too, but maybe not yet.
  for (const each of targets) if (isAsPlanned(each)) delete rest[each.service];
  const other = ownersOf(rest).find((owner) => !sameSource(owner, target.source));
  return other ? `${nameOf(other)} has the environment now` : null;
}

export const PLAN_FORMAT = 1;

/** What the workflow `deploy` writes about a run, in the artifact `deployment`. */
export interface Plan {
  format: typeof PLAN_FORMAT;
  environment: EnvironmentName;
  services: Service[];
  requestedBy: string;
  note: string;
  source: Source;
  /** Why nothing was deployed. */
  refused: string | null;
  targets: PlannedTarget[];
}

export interface PlannedTarget extends Target {
  version: string;
  message: string;
  /** What ran before. */
  from: { deploymentId: number; sha: string; version: string; source: Source } | null;
}

export function readPlan(data: unknown): Plan {
  const plan = object(data, "The plan");
  checkFormat(plan, PLAN_FORMAT, "The plan");
  return {
    format: PLAN_FORMAT,
    environment: oneOf(plan.environment, ENVIRONMENTS, "environment"),
    services: list(plan.services, (service) => oneOf(service, SERVICES, "Each service"), "services"),
    requestedBy: text(plan.requestedBy, "requestedBy"),
    note: text(plan.note, "note"),
    source: readSource(plan.source),
    refused: orNull(plan.refused, text),
    targets: list(plan.targets, (data) => {
      const target = object(data, "A target");
      return {
        service: oneOf(target.service, SERVICES, "service"),
        sha: text(target.sha, "sha"),
        source: readSource(target.source),
        why: oneOf(target.why, ["requested", "returned"], "why"),
        version: text(target.version, "version"),
        message: text(target.message, "message"),
        from: orNull(target.from, (data) => {
          const from = object(data, "from");
          return {
            deploymentId: number(from.deploymentId, "from.deploymentId"),
            sha: text(from.sha, "from.sha"),
            version: text(from.version, "from.version"),
            source: readSource(from.source),
          };
        }),
      };
    }, "targets"),
  };
}

/** How far the job of a service is, as the live data `deploy`. */
export interface Phase {
  service: Service;
  phase: string;
  done: number;
  total: number;
}

export function readPhase(data: unknown): Phase {
  const phase = object(data, "The phase");
  return {
    service: oneOf(phase.service, SERVICES, "service"),
    phase: text(phase.phase, "phase"),
    done: number(phase.done, "done"),
    total: number(phase.total, "total"),
  };
}

/** Reads the name of a run, such as `Deploy PR #12 to staging: frontend, backend`. */
export function readRunTitle(title: string): { kind: "deploy" | "test"; environment: EnvironmentName; what: string; details: string } | null {
  const deploy = /^Deploy (.+) to (\S+): (.*)$/.exec(title);
  if (deploy && isEnvironment(deploy[2])) {
    return { kind: "deploy", environment: deploy[2], what: deploy[1] ?? "", details: deploy[3] ?? "" };
  }
  const test = /^Test (\S+): (.*)$/.exec(title);
  if (test && isEnvironment(test[1])) return { kind: "test", environment: test[1], what: "", details: test[2] ?? "" };
  return null;
}

/** Reads a list such as `frontend,backend`. `all` or nothing means every service. */
export function readServices(given: string): Service[] {
  const names = given.toLowerCase().split(/[\s,]+/).filter(Boolean);
  if (names.length === 0 || (names.length === 1 && names[0] === "all")) return [...SERVICES];
  const unknown = names.find((name) => !isService(name));
  if (unknown !== undefined) throw new Error(`"${unknown}" is no service. Choose from ${SERVICES.join(", ")}`);
  return SERVICES.filter((service) => names.includes(service));
}
