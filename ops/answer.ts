// The last job of the workflow `deploy`, for deployments that a comment started. It says there how it went.

import { ENVIRONMENTS } from "../shared/config.ts";
import { oneOf } from "../shared/checks.ts";
import { nameOf, ownerOf, Unreadable } from "../shared/deployments.ts";
import { updateComment } from "./comments.ts";
import { connect, env, plain, readRunning, type RunningNow, runUrl } from "./github.ts";

const api = connect();
const environment = oneOf(env("ENVIRONMENT"), ENVIRONMENTS, "environment");
let unreadable = "";
const running = await readRunning(api, environment).catch((error) => {
  if (!(error instanceof Unreadable)) throw error;
  unreadable = plain(error.message);
  return {} as RunningNow;
});
const owner = ownerOf(running);
const rows = Object.values(running).map(
  ({ service, version, sha, source }) => `| ${service} | ${plain(version)} | \`${sha.slice(0, 7)}\` from ${nameOf(source)} |`,
);
const result = env("OUTCOME") === "success" ? "✅ Done" : "❌ This did not work";
const state = unreadable
  ? unreadable
  : owner
    ? `PR #${owner.number} has ${environment} now`
    : rows.length
      ? `${environment} runs only \`main\` now`
      : `Nothing runs in ${environment} yet`;
const table = rows.length ? `\n\n| Service | Version | Commit |\n| --- | --- | --- |\n${rows.join("\n")}` : "";
await updateComment(
  api,
  env("COMMENT_ID"),
  `${result}. ${state}. [See the run](${runUrl()}).${table}`,
);
