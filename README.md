# custom-ui-test

A mock shop with staging and production, made to try out
[GitHub Custom UI](https://github.com/ramielrowe/github-custom-ui) on the real GitHub. The workflow runs,
deployments, artifacts and test results are real. The servers are not.

The shop has three small services in [`services`](services): `frontend`, `backend` and `worker`. Each one is deployed
by its own job, to either environment.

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

## Other workflows

`approved-deploy`, `gate-deploy`, `gate-branch-secret`, `live-data` and `test-results` each try out one feature of
GitHub Custom UI. They have nothing to do with the shop.
