// What the workflows and the plugin both have to know.

export const SERVICES = ["frontend", "backend", "worker"] as const;
export type Service = (typeof SERVICES)[number];
export const isService = (name: unknown): name is Service => SERVICES.includes(name as Service);

export const ENVIRONMENTS = ["staging", "production"] as const;
export type EnvironmentName = (typeof ENVIRONMENTS)[number];
export const isEnvironment = (name: unknown): name is EnvironmentName =>
  ENVIRONMENTS.includes(name as EnvironmentName);

/**
 * Names in the workflows that the plugin and the scripts look for. GitHub checks none of them, so
 * `workflows.test.ts` does.
 */
export const WORKFLOWS = { deploy: ".github/workflows/deploy.yml", test: ".github/workflows/test-suite.yml" } as const;
export const DEPLOY_INPUTS = [
  "environment",
  "services",
  "pull_request",
  "commit",
  "take_over",
  "note",
  "on_behalf_of",
  "requested_by",
  "comment_id",
] as const;
export type DeployInput = (typeof DEPLOY_INPUTS)[number];
export const TEST_INPUTS = ["environment", "collections", "level", "match", "retries", "time_limit", "note"] as const;
export type TestInput = (typeof TEST_INPUTS)[number];
export const ARTIFACTS = {
  plan: { artifact: "deployment", file: "plan.json" },
  report: { artifact: "test-report", file: "summary.json" },
} as const;
export const LIVE_DATA = { deploy: "deploy", tests: "tests" } as const;
export const deployJob = (service: string): string => `Deploy ${service}`;
export const DEPLOY_STEPS = { create: "Create the deployment", record: "Record the result" } as const;

/** Production gets only what is on `main`. */
export const TAKES_PULL_REQUESTS: Record<EnvironmentName, boolean> = { staging: true, production: false };

export interface Collection {
  id: string;
  title: string;
  description: string;
}

/** The parts of the test suite. Each one is a file in `tests/collections`, and a job of its own. */
export const COLLECTIONS = [
  { id: "smoke", title: "Smoke", description: "Every service answers and finds the others" },
  { id: "catalog", title: "Catalog", description: "Browsing, searching and product pages" },
  { id: "checkout", title: "Checkout", description: "Carts, shipping costs and payment" },
  { id: "orders", title: "Orders", description: "What the worker does after a purchase" },
  { id: "speed", title: "Speed", description: "Response times against a limit that you set" },
] as const satisfies readonly Collection[];
export type CollectionId = (typeof COLLECTIONS)[number]["id"];

export const LEVELS = ["critical", "full"] as const;
export type Level = (typeof LEVELS)[number];

export const MAX_RETRIES = 3;
export const DEFAULT_TIME_LIMIT = 400;
