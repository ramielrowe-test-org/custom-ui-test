// Runs for a comment on a pull request, and when one is closed. Its code is always the one on `main`.

import { readFileSync } from "node:fs";
import { type DeployInput, TAKES_PULL_REQUESTS } from "../shared/config.ts";
import { ownersOf, Unreadable } from "../shared/deployments.ts";
import { type Command, HELP, readCommand } from "./commands.ts";
import { addComment } from "./comments.ts";
import { type Api, connect, env, plain, readRunning } from "./github.ts";

const start = (api: Api, inputs: Partial<Record<DeployInput, string>>) =>
  api("POST", "/actions/workflows/deploy.yml/dispatches", { ref: env("DEFAULT_BRANCH"), inputs });

async function onComment(api: Api, event: { comment: { id: number; body: string; user: { login: string } }; issue: { number: number } }) {
  const { comment, issue } = event;
  const login = comment.user.login;
  // Anyone can comment on a public repo.
  const { permission } = await api("GET", `/collaborators/${encodeURIComponent(login)}/permission`);
  if (permission !== "admin" && permission !== "write") {
    console.log(`${login} has no write access, so nothing happens`);
    return;
  }
  let command: Command | null;
  try {
    command = readCommand(comment.body);
  } catch (error) {
    await addComment(api, issue.number, `${plain((error as Error).message)}\n\n${HELP}`);
    return;
  }
  // Such as `/deployment`.
  if (!command) return;
  // Only a sign that something happens, so the command also works without it.
  await api("POST", `/issues/comments/${comment.id}/reactions`, { content: "eyes" }).catch(console.warn);

  const { action, environment, services, takeOver } = command;
  if (!TAKES_PULL_REQUESTS[environment]) {
    const text = `Only commits on \`main\` go to ${environment}. Merge this pull request, and then deploy \`main\` in the app.`;
    await addComment(api, issue.number, text);
    return;
  }
  const { head } = await api("GET", `/pulls/${issue.number}`);
  const names = services.join(", ");
  const what = action === "deploy" ? `Deploying ${names} from ${head.sha.slice(0, 7)}` : `Returning ${names} to \`main\``;
  const reply = await addComment(api, issue.number, `⏳ ${what}. Waiting for ${environment} to be free.`);
  await start(api, {
    environment,
    services: services.join(","),
    pull_request: action === "deploy" ? String(issue.number) : "",
    commit: action === "deploy" ? head.sha : "",
    on_behalf_of: String(issue.number),
    take_over: String(takeOver),
    requested_by: login,
    comment_id: String(reply),
  });
}

/** Nobody could give staging back for a pull request that is closed, so this does it. */
async function onClosed(api: Api, event: { pull_request: { number: number; merged: boolean }; sender: { login: string } }) {
  const { number, merged } = event.pull_request;
  const { workflow_runs } = await api("GET", "/actions/workflows/deploy.yml/runs?per_page=30");
  const isDeploying = workflow_runs.some(
    (run: { status: string; display_title: string }) =>
      run.status !== "completed" && run.display_title.startsWith(`Deploy PR #${number} to staging:`),
  );
  const why = merged ? "is merged" : "is closed";
  try {
    if (!isDeploying && !ownersOf(await readRunning(api, "staging")).some((owner) => owner.number === number)) {
      console.log("This pull request does not have staging");
      return;
    }
  } catch (error) {
    if (!(error instanceof Unreadable)) throw error;
    const text = `This pull request ${why}, but nobody can tell whether it has staging. ${plain(error.message)}. When that is solved, write \`/return staging\` here if it still does.`;
    await addComment(api, number, `❌ ${text}`);
    throw error;
  }
  const reply = await addComment(api, number, `⏳ This pull request ${why}, so staging goes back to \`main\`.`);
  await start(api, {
    environment: "staging",
    services: "all",
    on_behalf_of: String(number),
    requested_by: event.sender.login,
    comment_id: String(reply),
    note: `PR #${number} ${why}`,
  });
}

const api = connect();
const event = JSON.parse(readFileSync(env("GITHUB_EVENT_PATH"), "utf8"));
await (event.comment ? onComment(api, event) : onClosed(api, event));
