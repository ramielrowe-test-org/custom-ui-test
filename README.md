# custom-ui-test

A mock shop with staging and production, made to try out
[GitHub Custom UI](https://github.com/ramielrowe/github-custom-ui) on the real GitHub. The workflow runs,
deployments, artifacts and test results are real. The servers are not.

The shop has three small services in [`services`](services): `frontend`, `backend` and `worker`. Each one is deployed
by its own job, to either environment.

## Open the app

The folder [`plugin`](plugin) adds pages for the shop to GitHub Custom UI. They show what is live in each
environment and which pull request has staging. You can deploy, run tests and look into the results there.

You need Docker, and you have to be an owner of the organization for the setup. Start the app with:

```sh
./start.sh
```

This builds the image from your working copy and starts it on <http://localhost:4000>. It also opens a tunnel, so
that GitHub can send webhooks to your machine. The log contains a setup link, which registers and installs the
GitHub App. If you use another organization, set `GITHUB_ORG` in a file `.env` first, and name your copy of this
repo `custom-ui-test`.

To see the progress of jobs live, run the `gh variable set` command that the script prints. The address of the
tunnel changes when the tunnel starts again, so the variable has to be set again then.

To stop everything, run `docker compose down`. Add `--volumes` to also delete the data. In that case, delete the app
on GitHub too.

Each change on `main` is also published as `ghcr.io/ramielrowe-test-org/custom-ui-test`. To run that image on a server,
follow [Deploy](https://github.com/ramielrowe/github-custom-ui#deploy) and set `IMAGE` to it.

## Deploy a pull request

People with write access can write these commands as a comment on a pull request:

| Command                             | What it does                               |
| ----------------------------------- | ------------------------------------------ |
| `/deploy staging`                   | Deploys all services from the pull request |
| `/deploy staging frontend,backend`  | Deploys only these services                |
| `/return staging`                   | Deploys the latest `main` to staging       |

The workflow answers with a comment, and updates it when the deployment is done.

A few rules keep it clear what is on staging:

- **One pull request at a time has staging.** It keeps it until `/return staging`. Another one can take it over
  with `/deploy staging --take-over`. Services that still run code of the first one then go back to `main`.
- **Closing or merging** the pull request that has staging returns staging to `main`.
  GitHub does not report this while there is a merge conflict. Write `/return staging` yourself in that case.
- **Production takes only commits on `main`.** Start those deployments in the app, or with the workflow `deploy`.
- **Pull requests from forks** cannot be deployed.

## Test an environment

The workflow `test-suite` tests what is deployed. As there are no servers, each job starts the deployed commits of
the services on its runner, and sends requests to them. So a pull request that breaks the backend fails the tests
once it is on staging.

These inputs choose what runs:

| Input         | Meaning                                                                             |
| ------------- | ----------------------------------------------------------------------------------- |
| `collections` | `smoke`, `catalog`, `checkout`, `orders` and `speed`, separated by commas, or `all` |
| `level`       | `critical` for the most important tests, or `full`                                  |
| `match`       | Only tests with this text in their name                                             |
| `retries`     | How often a failed test is tried again                                              |
| `time_limit`  | The limit for the speed tests in milliseconds                                       |

To run the same tests against your working copy, use `npm run shop-tests`. It needs Node.js 24.

## What the workflows report

- **Deployments** on GitHub have a `payload` with the service, the version, the commit, the pull request and the person
  who asked. The newest successful one of a service says what is live.
- **The artifact `deployment`** has the plan of a deploy run: what ran before, what replaces it, and why something was
  refused.
- **The artifact `test-report`** has a summary, and a file for each test with its steps, its requests and its error.
- **Live data** shows the progress of both workflows while they run. Set the repo variable `BACKEND_URL` to the public address
  of your GitHub Custom UI for that.

Deployments, plans and reports have a `format` number, so that older and newer versions of the workflows and the plugin
work side by side. [Let a plugin evolve](https://github.com/ramielrowe/github-custom-ui/blob/main/docs/evolving-plugins.md)
explains the approach, with this repo as the example.

## Other workflows

`approved-deploy`, `gate-deploy`, `gate-branch-secret`, `live-data` and `test-results` each try out one feature of
GitHub Custom UI. They have nothing to do with the shop.
