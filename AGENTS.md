# Notes for agents

This file is for what agents need to know. `CLAUDE.md` only points to it. The README is for people. It assumes that they
know GitHub, CI/CD and infrastructure. Keep its sentences simple, without em-dashes.

- This repo is public. Anyone can comment and open pull requests.
- Run `npm run typecheck`, `npm test` and `npm run shop-tests` in the session. CI runs on `main`, and on a pull request only
  with the label `run-ci`. Add that only when someone asks.
- `shared` is used by the workflows and by the plugin. So it may use neither Node nor the browser.
- `decide` in `shared/deployments.ts` has all rules about who may deploy what. The workflow obeys it, and the plugin shows its
  answer before someone starts a deployment.
- The state of an environment is in GitHub's deployments and nowhere else. `payload` is a `Release`. See
  [Formats](#formats) before you change it.
- The jobs use `environment` with `deployment: false`, because GitHub's own deployment would name the commit of `main`.
- Only `plan` in `deploy.yml` decides. It runs inside the concurrency group of the environment, so nothing changes until the jobs
  are done. `deploy.ts start` checks again, because someone can run a failed job again much later.
- Scripts and rules always come from `main`. Code of a pull request is checked out only as `source`, and jobs with a token
  that can write never run it. Only the jobs of `test-suite` run it, as the user `nobody`, so that it cannot read the credentials
  of the job. Keep it so, because the job can get tokens for live data.
- GitHub blocks `pull_request_target` in public repos, also the event for a closed one. So `pull-request.yml` uses `pull_request`.
- `requested_by`, `comment_id` and `on_behalf_of` are for `ops/pull-request.ts`. `requested_by` counts only when a workflow of this repo
  started the run.
- The names of runs are read by `readRunTitle`. Change both together, and keep reading the old ones.
- What the plugin looks for in the workflows is in `shared/config.ts`: inputs, artifacts, live data, jobs and steps.
  `workflows.test.ts` compares it with the YAML. The scripts use the same constant for live data.
- Add a test of the shop to a file in `tests/collections`. Its ID is its place in the list, so add it at the end.
- `approvals.yml`, `gate-rules.json` and the workflows that the README lists under "Other workflows" belong to tries on the real
  GitHub. Leave them alone.

## Formats

`docs/evolving-plugins.md` in `ramielrowe/github-custom-ui` explains the reasons. `Release`, `Plan` and `Report` have a
`format`. Data without one has format 1.

- A merge changes the workflows at once. The app changes only when someone updates it, and a tab that is open even later.
  A run that someone starts again uses its old scripts, up to 30 days later. So old and new code read the same data.
- Add fields, and make them optional in the reader. That needs no new number, as long as code that
  ignores them is still right.
- A new number is only for data that older code would misread. Then all deployments stop for older scripts. So first
  write the old and the new fields together, and let the reader accept the next number. For that, raise only the number that it gives
  to `checkFormat`. Then update the app, wait 30 days for the old runs, and only after that raise the constant and drop the old fields.
- `test-plan.ts` and `test-report.ts` save what the readers returned. So a release inside a report has only the newest shape. While
  both shapes are written, that has to include the old fields too.
- Older code does not know a new service, so it ignores its deployments and cannot open its plans. Update the app before the first
  deployment of it, and don't run older deployments again for 30 days.
- `Release` needs the most care. Deployments don't expire, and `Report` contains releases too. `service` stays where it is in
  every format.
- When `readRunning` or `useEnvironment` cannot read the newest successful deployment of a service, that is an error. Never skip
  it, because the one before is not what is live. To solve it, bring back scripts that can read it. If that is
  impossible, set that deployment to `inactive` and deploy the service again at once. Until then, nobody knows who has the environment.
- Reports name collections and services as text, so that they still open after one is removed. Plans don't, because `deploy.ts`
  acts on them.
- Never change a file in `shared/samples`. After a change to what the workflows write, add one. Delete one only together with
  the support for its format, when nothing on GitHub has it any more.
- A new input needs a default, and has to be on `main` before an app that sends it is in use. Remove one only after no app
  sends it, because GitHub refuses a run with an unknown input.

## Plugin

- `docs/plugins.md` in `ramielrowe/github-custom-ui` is the guide. Use only what `@github-custom-ui/sdk` exports. If something is
  missing, add it there.
- The plugin has no types here, because the SDK is not on npm. With a clone of `github-custom-ui` beside this repo and `npm ci`
  in it, check with `node packages/shell/build-ui.ts --check-types ../custom-ui-test`. The build of the image does it too.
- The form for deployments asks `decide`, and sends the commit that the person saw. The workflow has the last word.
- `shared/catalog.json` lists the tests for the form. After a change to them, run `npm run catalog`.
- Anyone can choose the name of a run with a pull request. So `describeRun` counts only runs of `workflow_dispatch`, and a page
  for one run also checks the workflow.
- Right after its start, a run has the name of its workflow. So a page for one run goes through `LoadRun`.
- Titles of pull requests, notes and artifacts can hold anything. Show them only as text.
- `start.sh` and `compose.yaml` are for a person's own machine. Only the addresses in `only-public` can be reached through the tunnel.
