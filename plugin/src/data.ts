import {
  type Loaded,
  type RepoRef,
  type Run,
  useDeployments,
  useGitHub,
  useRepeat,
  useRuns,
  useSession,
  useWorkflowForm,
  useWorkflows,
} from "@github-custom-ui/sdk";
import { useEffect, useMemo } from "react";
import { list, NewerFormat, number, object, text } from "../../shared/checks.ts";
import { type EnvironmentName, SERVICES, WORKFLOWS } from "../../shared/config.ts";
import { type Release, type Running, readRelease, readRunTitle, serviceOf } from "../../shared/deployments.ts";

/** The repo that this plugin is about. */
export function useShop(): RepoRef {
  const { organization } = useSession();
  return useMemo(() => ({ owner: organization, name: "custom-ui-test" }), [organization]);
}

export const TITLES: Record<EnvironmentName, string> = { staging: "Staging", production: "Production" };

/** For data from a workflow. The workflows change with each merge, and the app only when someone updates it. */
export const orUpdate =
  <T>(read: (data: unknown) => T) =>
  (data: unknown): T => {
    try {
      return read(data);
    } catch (cause) {
      if (!(cause instanceof NewerFormat)) throw cause;
      throw new Error(`${cause.message}. Reload the page. If that does not help, update the app.`, { cause });
    }
  };
const readDeployed = orUpdate(readRelease);

export interface Deployed extends Release {
  deploymentId: number;
  runId: number | null;
  at: string;
}

export interface EnvironmentState {
  /** What is live. Undefined while it loads. */
  running: Running<Deployed> | undefined;
  error: Error | null;
  refetch: () => void;
}

/** More than this, and a service was probably never deployed. */
const MOST = 500;

/**
 * What is live in an environment: the newest successful deployment of each service. It is an error when that one
 * cannot be read, because the one before is not what is live.
 */
export function useEnvironment(environment: EnvironmentName): EnvironmentState {
  const { data, error, hasMore, isLoadingMore, loadMore, refetch } = useDeployments(useShop(), {
    environment,
  });
  const { running, unreadable } = useMemo(() => {
    const running: Running<Deployed> = {};
    for (const { id, payload, state, runId, updatedAt } of data ?? []) {
      const service = state === "success" ? serviceOf(payload) : null;
      if (!service || running[service]) continue;
      try {
        running[service] = { ...readDeployed(payload), deploymentId: id, runId, at: updatedAt };
      } catch (cause) {
        const why = cause instanceof Error ? cause.message : String(cause);
        return { running, unreadable: new Error(`What is live as ${service} cannot be read. ${why}`, { cause }) };
      }
    }
    return { running, unreadable: null };
  }, [data]);
  const isUnclear =
    data !== undefined && hasMore && data.length < MOST && SERVICES.some((service) => !running[service]);
  const goesOn = isUnclear && error === null && unreadable === null;
  // The list comes in parts, and a service can have its latest deployment further back.
  useEffect(() => {
    if (goesOn && !isLoadingMore) loadMore();
  });
  return {
    running: data === undefined || unreadable || isUnclear ? undefined : running,
    error: error ?? unreadable,
    refetch,
  };
}

export type Kind = keyof typeof WORKFLOWS;

export function useWorkflow(kind: Kind) {
  const workflows = useWorkflows(useShop());
  return { ...workflows, data: workflows.data?.find(({ path }) => path === WORKFLOWS[kind]) };
}

/** Why this person cannot start a workflow, or null. Undefined while it loads. */
export function useWhyNot(workflowId: number, branch: string): Loaded<string | null> {
  const form = useWorkflowForm(useShop(), workflowId, { ref: branch });
  return {
    ...form,
    data: form.data && (form.data.canStart.allowed ? null : (form.data.canStart.reason ?? "Not allowed")),
  };
}

export interface NamedRun {
  run: Run;
  environment: EnvironmentName;
  /** What a deployment is from, such as `PR #7`. */
  what: string;
  /** The services or collections. */
  details: string;
}

const spaced = (names: string) =>
  names
    .split(/[\s,]+/)
    .filter(Boolean)
    .join(", ");

/**
 * What the name of a run says. Null for a run of another workflow.
 *
 * Anyone can choose the name of a run with a pull request, and even change the file of the workflow in it. So only
 * runs count that someone with write access started.
 */
export function describeRun(run: Run): (NamedRun & { kind: Kind }) | null {
  const title = run.event === "workflow_dispatch" ? readRunTitle(run.title) : null;
  if (!title) return null;
  const { kind, environment, what, details } = title;
  // The name of a run from a commit has the whole SHA.
  return {
    kind,
    run,
    environment,
    what: /^[0-9a-f]{40}$/.test(what) ? what.slice(0, 7) : what,
    details: spaced(details),
  };
}

/** How many runs are looked through before it says that there are none. */
const MOST_RUNS = 150;

/** The latest deploy runs or test runs of an environment, or of both. */
export function useNamedRuns(workflowId: number, environment?: EnvironmentName) {
  const runs = useRuns(useShop(), { workflowId, event: "workflow_dispatch" });
  const data = useMemo(
    () =>
      runs.data?.flatMap((run) => {
        const named = describeRun(run);
        return named && (environment === undefined || named.environment === environment) ? [named] : [];
      }),
    [runs.data, environment],
  );
  // The other environment can have all of the latest ones.
  const { hasMore, isLoadingMore, loadMore, error } = runs;
  const goesOn = hasMore && error === null && (runs.data?.length ?? 0) < MOST_RUNS && !data?.some(isFinished);
  useEffect(() => {
    if (goesOn && !isLoadingMore) loadMore();
  });
  return { ...runs, data, isSearching: goesOn };
}

const isFinished = ({ run }: NamedRun) => run.state === "completed";

export interface Commit {
  sha: string;
  message: string;
  author: string;
  at: string;
}

export interface PullRequest {
  number: number;
  title: string;
  branch: string;
  sha: string;
  author: string;
  updatedAt: string;
  isFork: boolean;
  isDraft: boolean;
  isOpen: boolean;
}

/** GitHub does not report changes to these, so they load again from time to time. */
function useFromGitHub<T>(path: string, read: (data: unknown) => T): Loaded<T, Error> {
  const loaded = useGitHub(path);
  useRepeat(true, 60_000, loaded.refetch);
  const result = useMemo(() => {
    if (!loaded.data) return { data: undefined, error: null };
    try {
      return { data: read(loaded.data.data), error: null };
    } catch (cause) {
      return { data: undefined, error: new Error("GitHub's answer was not as expected", { cause }) };
    }
  }, [loaded.data]);
  return { ...loaded, data: result.data, error: loaded.error ?? result.error };
}

const login = (user: unknown) => (user ? text(object(user).login) : "Deleted account");
const firstLine = (message: string) => message.split("\n")[0] ?? "";

/** The newest commits on `main`, or only those that changed something in a folder. */
export const useCommits = (repo: RepoRef, branch: string, folder?: string) =>
  useFromGitHub(
    `/repos/${repo.owner}/${repo.name}/commits?sha=${encodeURIComponent(branch)}&per_page=${folder ? `${MOST_LISTED}&path=${folder}` : 1}`,
    (data) =>
      list(data, (item): Commit => {
        const { sha, commit, author } = object(item);
        const { message, author: git } = object(commit);
        const { name, date } = object(git);
        return {
          sha: text(sha),
          message: firstLine(text(message)),
          author: author ? login(author) : text(name),
          at: text(date),
        };
      }),
  );

function readPullRequest(data: unknown, repo: RepoRef): PullRequest {
  const pull = object(data);
  const head = object(pull.head);
  const from = head.repo ? text(object(head.repo).full_name) : null;
  return {
    number: number(pull.number),
    title: text(pull.title),
    branch: text(head.ref),
    sha: text(head.sha),
    author: login(pull.user),
    updatedAt: text(pull.updated_at),
    isFork: from?.toLowerCase() !== `${repo.owner}/${repo.name}`.toLowerCase(),
    isDraft: pull.draft === true,
    isOpen: pull.state === "open",
  };
}

export const MOST_LISTED = 50;
const openPullRequests = (repo: RepoRef) =>
  `/repos/${repo.owner}/${repo.name}/pulls?state=open&sort=updated&direction=desc&per_page=${MOST_LISTED}`;

/** The open ones that changed last. */
export const usePullRequests = (repo: RepoRef) =>
  useFromGitHub(openPullRequests(repo), (data) => list(data, (item) => readPullRequest(item, repo)));

/** One that a link names, which can be missing in the list. Null without a number. */
export const usePullRequest = (repo: RepoRef, number: number | undefined) =>
  useFromGitHub(
    // A hook always has to load something, and this is loaded anyway.
    number ? `/repos/${repo.owner}/${repo.name}/pulls/${number}` : openPullRequests(repo),
    (data) => (number ? readPullRequest(data, repo) : null),
  );

/** What a branch has that a commit does not have yet. */
export const useNewer = (repo: RepoRef, sha: string, branch: string) =>
  useFromGitHub(
    `/repos/${repo.owner}/${repo.name}/compare/${sha}...${encodeURIComponent(branch)}`,
    (data) => {
      const { ahead_by, files } = object(data);
      return {
        commits: number(ahead_by),
        files: files === undefined ? [] : list(files, (file) => text(object(file).filename)),
      };
    },
  );
