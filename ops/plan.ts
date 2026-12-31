// The first job of the workflow `deploy`. It decides which commit goes to which service, or that nothing does.
// Deployments to one environment run one after another, so nothing changes in the meantime.

import { mkdirSync, writeFileSync } from "node:fs";
import { ENVIRONMENTS, type EnvironmentName, type Service } from "../shared/config.ts";
import { oneOf } from "../shared/checks.ts";
import { decide, nameOf, type Plan, PLAN_FORMAT, type PlannedTarget, readServices, type Source, Unreadable } from "../shared/deployments.ts";
import { updateComment } from "./comments.ts";
import { type Api, complain, connect, env, GitHubError, plain, readRunning, requester, runUrl, setOutput } from "./github.ts";

const SHA = /^[0-9a-f]{40}$/;

class Refused extends Error {}

/** A number, or null for nothing. */
function readNumber(name: string): number | null {
  const given = env(name).replace(/^#/, "");
  if (!given) return null;
  if (!/^\d{1,9}$/.test(given)) throw new Refused(`${name.toLowerCase()} has to be a number`);
  return Number(given);
}

async function mainHead(api: Api): Promise<string> {
  const { commit } = await api("GET", `/branches/${encodeURIComponent(env("DEFAULT_BRANCH"))}`);
  return commit.sha;
}

/** How the second commit relates to the first one. Null when GitHub does not know one of them. */
async function compare(api: Api, from: string, to: string): Promise<string | null> {
  try {
    return (await api("GET", `/compare/${from}...${to}?per_page=1`)).status;
  } catch (error) {
    if (error instanceof GitHubError && [404, 422].includes(error.status)) return null;
    throw error;
  }
}

/** Finds the pull request, and the commit of it that goes out. */
async function fromPullRequest(api: Api, number: number, commit: string): Promise<{ source: Source; sha: string }> {
  const pull = await api("GET", `/pulls/${number}`).catch((error) => {
    if (error instanceof GitHubError && error.status === 404) throw new Refused(`There is no pull request #${number}`);
    throw error;
  });
  if (pull.state !== "open") throw new Refused(`PR #${number} is closed`);
  // Everyone can open a pull request from a fork, and nobody here controls what gets pushed to it.
  if (pull.head.repo?.full_name !== env("GITHUB_REPOSITORY")) {
    throw new Refused(`PR #${number} comes from a fork. Only branches of this repo can be deployed`);
  }
  const sha = commit || pull.head.sha;
  if (sha !== pull.head.sha) {
    const status = await compare(api, sha, pull.head.sha);
    const onMain = await compare(api, await mainHead(api), sha);
    // It has to be a part of the pull request, and not only of what the pull request started from.
    if (status !== "ahead" || (onMain !== "ahead" && onMain !== "diverged")) {
      throw new Refused(`${sha.slice(0, 7)} is not a commit of PR #${number}. Someone may have pushed over it`);
    }
  }
  return { sha, source: { type: "pull_request", number, title: pull.title.slice(0, 200), branch: pull.head.ref } };
}

async function fromMain(commit: string, head: string, api: Api): Promise<{ source: Source; sha: string }> {
  if (commit && commit !== head) {
    if ((await compare(api, commit, head)) !== "ahead") throw new Refused(`${commit.slice(0, 7)} is not on main`);
  }
  return { sha: commit || head, source: { type: "main" } };
}

/** What a commit has for a service. */
async function describe(api: Api, service: Service, sha: string) {
  const [file, commit] = await Promise.all([
    api("GET", `/contents/services/${service}/package.json?ref=${sha}`).catch((error) => {
      if (error instanceof GitHubError && error.status === 404) {
        throw new Refused(`The commit ${sha.slice(0, 7)} has no ${service}`);
      }
      throw error;
    }),
    api("GET", `/commits/${sha}?per_page=1`),
  ]);
  let version: unknown;
  try {
    ({ version } = JSON.parse(Buffer.from(file.content, "base64").toString()));
  } catch {
    throw new Refused(`The package.json of the ${service} in ${sha.slice(0, 7)} is not valid JSON`);
  }
  return {
    version: String(version).slice(0, 40),
    message: String(commit.commit.message).split("\n")[0]?.slice(0, 200) ?? "",
  };
}

async function makePlan(api: Api, plan: Plan): Promise<void> {
  const commit = env("COMMIT").toLowerCase();
  if (commit && !SHA.test(commit)) throw new Refused("commit has to be a full SHA");
  try {
    plan.services = readServices(env("SERVICES"));
  } catch (error) {
    throw new Refused((error as Error).message);
  }
  const pullRequest = readNumber("PULL_REQUEST");
  const [mainSha, running] = await Promise.all([mainHead(api), readRunning(api, plan.environment)]);
  const { source, sha } = await (pullRequest === null
    ? fromMain(commit, mainSha, api)
    : fromPullRequest(api, pullRequest, commit));
  plan.source = source;
  const decision = decide({
    environment: plan.environment,
    services: plan.services,
    source,
    sha,
    mainSha,
    running,
    onBehalfOf: pullRequest ?? readNumber("ON_BEHALF_OF"),
    takeOver: env("TAKE_OVER") === "true",
  });
  if (!decision.ok) {
    throw new Refused(decision.takeOverHelps ? `${decision.reason}. Take it over to deploy anyway` : decision.reason);
  }
  plan.targets = await Promise.all(
    decision.targets.map(async (target): Promise<PlannedTarget> => {
      const current = running[target.service];
      const from = current && {
        deploymentId: current.deploymentId,
        sha: current.sha,
        version: current.version,
        source: current.source,
      };
      return { ...target, ...(await describe(api, target.service, target.sha)), from: from ?? null };
    }),
  );
}

const environment: EnvironmentName = oneOf(env("ENVIRONMENT"), ENVIRONMENTS, "environment");
const api = connect();
const plan: Plan = {
  format: PLAN_FORMAT,
  environment,
  services: [],
  requestedBy: requester(),
  note: env("NOTE").slice(0, 500),
  source: { type: "main" },
  refused: null,
  targets: [],
};
try {
  await makePlan(api, plan);
} catch (error) {
  if (!(error instanceof Refused || error instanceof Unreadable)) throw error;
  plan.refused = error.message;
}
mkdirSync("out", { recursive: true });
writeFileSync("out/plan.json", JSON.stringify(plan, null, 2));
setOutput("targets", plan.targets);
setOutput("refused", String(plan.refused !== null));

const link = `[See the run](${runUrl()})`;
if (plan.refused !== null) {
  complain(plan.refused);
  const hint = plan.refused.includes("Take it over") ? " with `--take-over`" : "";
  await updateComment(api, env("COMMENT_ID"), `❌ Nothing was deployed. ${plain(plan.refused)}${hint}. ${link}.`);
} else {
  const lines = plan.targets.map(
    ({ service, version, sha, source, why }) =>
      `| ${service} | ${plain(version)} | \`${sha.slice(0, 7)}\` from ${nameOf(source)}${why === "returned" ? ", because another pull request had it" : ""} |`,
  );
  const table = `| Service | Version | Commit |\n| --- | --- | --- |\n${lines.join("\n")}`;
  writeFileSync(env("GITHUB_STEP_SUMMARY"), `## Deploying to ${environment}\n\n${table}\n`);
  await updateComment(api, env("COMMENT_ID"), `⏳ Deploying to ${environment}. ${link}.\n\n${table}`);
}
