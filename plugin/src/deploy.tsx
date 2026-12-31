import {
  Alert,
  Button,
  Checkbox,
  Confirm,
  defineFilters,
  Field,
  Input,
  Loading,
  Problem,
  params as param,
  TimeAgo,
  useFilters,
  useNavigate,
  useRepo,
  useStartWorkflow,
} from "@github-custom-ui/sdk";
import { type ReactNode, useState } from "react";
import {
  type EnvironmentName,
  isService,
  SERVICES,
  type Service,
  TAKES_PULL_REQUESTS,
} from "../../shared/config.ts";
import { type Decision, decide, nameOf, type Running, type Source } from "../../shared/deployments.ts";
import {
  type Commit,
  type Deployed,
  type PullRequest,
  TITLES,
  useCommits,
  useEnvironment,
  usePullRequests,
  useShop,
  useWhyNot,
  useWorkflow,
} from "./data.ts";
import { Choice, Section, Submit } from "./form.tsx";
import { EnvironmentPage, Notice, SERVICE_TITLES, SourceTag, Tag } from "./parts.tsx";

const filters = defineFilters({
  from: param.choice(["main", "pull", "commit"], "main"),
  pull: param.number(),
  commit: param.text(),
  /** Separated by commas. All of them without this. */
  services: param.text(),
  takeOver: param.flag(),
});

function DeployPage({ environment }: { environment: EnvironmentName }) {
  const shop = useShop();
  const repo = useRepo(shop);
  const workflow = useWorkflow("deploy");
  const live = useEnvironment(environment);
  const error = repo.error ?? workflow.error ?? live.error;
  return (
    <EnvironmentPage environment={environment}>
      <h1>Deploy to {TITLES[environment].toLowerCase()}</h1>
      <Problem error={error} />
      {!error && (repo.isLoading || workflow.isLoading || !live.running) && <Loading />}
      {repo.data && workflow.data && live.running && (
        <Form
          environment={environment}
          workflowId={workflow.data.id}
          branch={repo.data.defaultBranch}
          running={live.running}
        />
      )}
      {!workflow.isLoading && !workflow.error && !workflow.data && (
        <Alert>The repo has no workflow to deploy.</Alert>
      )}
    </EnvironmentPage>
  );
}

interface FormProps {
  environment: EnvironmentName;
  workflowId: number;
  branch: string;
  running: Running<Deployed>;
}

function Form({ environment, workflowId, branch, running }: FormProps) {
  const shop = useShop();
  const [chosen, change] = useFilters(filters);
  const [note, setNote] = useState("");
  const commits = useCommits(shop, branch);
  const versions = useCommits(shop, branch, "services");
  const pulls = usePullRequests(shop);
  const whyNot = useWhyNot(workflowId, branch);
  const start = useStartWorkflow();
  const navigate = useNavigate();

  const takesPulls = TAKES_PULL_REQUESTS[environment];
  const from = chosen.from === "pull" && !takesPulls ? "main" : chosen.from;
  const services: Service[] =
    chosen.services === undefined ? [...SERVICES] : chosen.services.split(",").filter(isService);
  const setServices = (services: Service[]) =>
    change({ services: services.length === SERVICES.length ? undefined : services.join(",") || "none" });

  const newest = commits.data?.[0];
  const pull = pulls.data?.find(({ number, isFork }) => number === chosen.pull && !isFork);
  const target: { source: Source; sha: string; message: string } | undefined =
    from === "main"
      ? newest && { source: { type: "main" }, sha: newest.sha, message: newest.message }
      : from === "commit"
        ? chosen.commit && /^[0-9a-f]{40}$/.test(chosen.commit)
          ? {
              source: { type: "main" },
              sha: chosen.commit,
              message:
                versions.data?.find(({ sha }) => sha === chosen.commit)?.message ?? "An earlier version",
            }
          : undefined
        : pull && {
            source: { type: "pull_request", number: pull.number, title: pull.title, branch: pull.branch },
            sha: pull.sha,
            message: pull.title,
          };

  const ask = (takeOver: boolean): Decision | undefined =>
    target &&
    newest &&
    decide({
      environment,
      services,
      source: target.source,
      sha: target.sha,
      mainSha: newest.sha,
      running,
      onBehalfOf: target.source.type === "pull_request" ? target.source.number : null,
      takeOver,
    });
  const isTaken = ask(false)?.ok === false && ask(true)?.ok === true;
  const decision = ask(chosen.takeOver);
  // Shows what would happen, also before the person agrees to take the environment over.
  const preview = ask(true);

  const deploy = async () => {
    if (!target || !decision?.ok) return;
    const result = await start.run({
      repo: shop,
      workflowId,
      ref: branch,
      inputs: {
        environment,
        services: services.length === SERVICES.length ? "all" : services.join(","),
        pull_request: target.source.type === "pull_request" ? String(target.source.number) : "",
        // What the person saw here, even if someone pushes in the meantime.
        commit: target.sha,
        take_over: chosen.takeOver,
        note: note.trim(),
      },
    });
    if (result.ok) navigate({ to: `/deployments/${result.data.runId}` });
  };

  const isBlocked = !decision?.ok || start.isRunning || start.isSwitchedOff || whyNot.data !== null;
  const count = preview?.ok ? preview.targets.length : 0;
  const what = `${count} ${count === 1 ? "service" : "services"}`;
  const action = count === 0 ? "Deploy" : `Deploy ${what}`;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (environment !== "production" && !isBlocked) void deploy();
      }}
    >
      {whyNot.data && <Alert>{whyNot.data}</Alert>}
      <Problem error={whyNot.error} retry={whyNot.refetch} />

      <Section title="What do you want to deploy?">
        <div className={`grid gap-3 ${takesPulls ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
          <Choice
            type="radio"
            name="from"
            checked={from === "main"}
            onChange={() => change({ from: "main" })}
            title="The latest main"
          >
            {newest ? <CommitText commit={newest} /> : "Loading…"}
          </Choice>
          {takesPulls && (
            <Choice
              type="radio"
              name="from"
              checked={from === "pull"}
              onChange={() => change({ from: "pull" })}
              title="A pull request"
            >
              Try it before you merge it
            </Choice>
          )}
          <Choice
            type="radio"
            name="from"
            checked={from === "commit"}
            onChange={() => change({ from: "commit" })}
            title="An earlier version"
          >
            Go back to something that worked
          </Choice>
        </div>
        <Problem error={commits.error} retry={commits.refetch} />
        {from === "pull" && (
          <>
            <Problem error={pulls.error} retry={pulls.refetch} />
            <PullRequests
              pulls={pulls.data}
              running={running}
              chosen={pull?.number}
              onChoose={(pull) => change({ pull })}
            />
          </>
        )}
        {from === "commit" && (
          <>
            <p className="mt-4 mb-0 text-muted">These commits on main changed a service.</p>
            <Problem error={versions.error} retry={versions.refetch} />
            <Commits
              commits={versions.data}
              running={running}
              chosen={chosen.commit}
              onChoose={(commit) => change({ commit })}
            />
          </>
        )}
      </Section>

      <Section title="Which services?">
        <div className="grid gap-3 md:grid-cols-3">
          {SERVICES.map((service) => {
            const now = running[service];
            return (
              <Choice
                key={service}
                type="checkbox"
                name="service"
                checked={services.includes(service)}
                onChange={() =>
                  setServices(SERVICES.filter((each) => services.includes(each) !== (each === service)))
                }
                title={SERVICE_TITLES[service]}
              >
                {now ? `Now ${now.version} from ${nameOf(now.source)}` : "Not deployed yet"}
              </Choice>
            );
          })}
        </div>
      </Section>

      <Section title="What will change">
        {!target && from === "pull" && <p className="mb-4 text-muted">Choose a pull request first.</p>}
        {!target && from === "commit" && <p className="mb-4 text-muted">Choose a version first.</p>}
        {target && services.length === 0 && <p className="mb-4 text-muted">Choose at least one service.</p>}
        {preview?.ok && target && newest && (
          <Preview
            decision={preview}
            running={running}
            message={target.message}
            mainMessage={newest.message}
          />
        )}
        {isTaken && decision && (
          <Notice>
            <Checkbox checked={chosen.takeOver} onChange={() => change({ takeOver: !chosen.takeOver })}>
              <TakeOverText environment={environment} running={running} source={target?.source} />
            </Checkbox>
          </Notice>
        )}
        <Field label="Why are you deploying? (optional)" className="max-w-xl">
          <Input value={note} maxLength={500} onChange={({ target }) => setNote(target.value)} />
        </Field>
      </Section>

      <Problem error={start.error} />
      <Submit summary={preview?.ok ? `${what} on ${environment}` : "Nothing to deploy yet"}>
        {environment === "production" ? (
          <Confirm action={action} question="Deploy to production?" disabled={isBlocked} onConfirm={deploy} />
        ) : (
          <Button type="submit" variant="primary" disabled={isBlocked}>
            {start.isRunning ? "Starting…" : action}
          </Button>
        )}
      </Submit>
    </form>
  );
}

const CommitText = ({ commit }: { commit: Commit }) => (
  <>
    <code>{commit.sha.slice(0, 7)}</code> {commit.message}
  </>
);

function TakeOverText({
  environment,
  running,
  source,
}: {
  environment: EnvironmentName;
  running: Running<Deployed>;
  source: Source | undefined;
}) {
  const owner = Object.values(running)
    .map(({ source }) => source)
    .find((source) => source.type === "pull_request");
  if (owner?.type !== "pull_request") return null;
  const name = `PR #${owner.number} “${owner.title}”`;
  return source?.type === "main" ? (
    <span>
      Replace {name}, which has {environment} now
    </span>
  ) : (
    <span>
      Take {environment} over from {name}
    </span>
  );
}

/** The services on each side, as `now` and `after`. */
function Preview({
  decision,
  running,
  message,
  mainMessage,
}: {
  decision: Extract<Decision, { ok: true }>;
  running: Running<Deployed>;
  message: string;
  mainMessage: string;
}) {
  return (
    <ul className="mb-4 divide-y rounded-box border">
      {SERVICES.map((service) => {
        const now = running[service];
        const next = decision.targets.find((target) => target.service === service);
        return (
          <li
            key={service}
            className={`grid gap-x-4 gap-y-1 px-4 py-3 md:grid-cols-[6rem_1fr_1.5rem_1fr] ${next ? "" : "text-muted"}`}
          >
            <span className="font-semibold">{SERVICE_TITLES[service]}</span>
            <Side sha={now?.sha} source={now?.source}>
              {now?.version ?? "Not deployed"}
            </Side>
            <span aria-hidden="true" className="hidden md:inline">
              {next && "→"}
            </span>
            {next ? (
              <Side sha={next.sha} source={next.source}>
                {next.sha === now?.sha
                  ? "The same commit again"
                  : next.why === "returned"
                    ? mainMessage
                    : message}
                {next.why === "returned" && (
                  <span className="block text-attention text-sm">
                    Goes back to main, because its pull request loses the environment
                  </span>
                )}
              </Side>
            ) : (
              <span>Stays as it is</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const Side = ({
  sha,
  source,
  children,
}: {
  sha: string | undefined;
  source: Source | undefined;
  children: ReactNode;
}) => (
  <span className="min-w-0 wrap-anywhere">
    {source && <SourceTag source={source} />} {sha && <code>{sha.slice(0, 7)}</code>} {children}
  </span>
);

const LIST = "mt-4 grid max-h-96 gap-2 overflow-y-auto";

function PullRequests({
  pulls,
  running,
  chosen,
  onChoose,
}: {
  pulls: PullRequest[] | undefined;
  running: Running<Deployed>;
  chosen: number | undefined;
  onChoose: (number: number) => void;
}) {
  if (!pulls) return <Loading />;
  if (pulls.length === 0) return <p className="mb-4 text-muted">There are no open pull requests.</p>;
  const isLive = (number: number) =>
    Object.values(running).some(({ source }) => source.type === "pull_request" && source.number === number);
  return (
    <div className={LIST}>
      {pulls.map(({ number, title, branch, sha, author, updatedAt, isFork, isDraft }) => (
        <Choice
          key={number}
          type="radio"
          name="pull"
          checked={number === chosen}
          disabled={isFork}
          onChange={() => onChoose(number)}
          title={
            <>
              #{number} {title} {isDraft && <Tag>Draft</Tag>} {isLive(number) && <Tag strong>On staging</Tag>}
            </>
          }
        >
          {isFork ? (
            "From a fork, so it cannot be deployed"
          ) : (
            <>
              <code>{sha.slice(0, 7)}</code> on {branch}
            </>
          )}{" "}
          · by {author} · updated <TimeAgo at={updatedAt} />
        </Choice>
      ))}
    </div>
  );
}

function Commits({
  commits,
  running,
  chosen,
  onChoose,
}: {
  commits: Commit[] | undefined;
  running: Running<Deployed>;
  chosen: string | undefined;
  onChoose: (sha: string) => void;
}) {
  if (!commits) return <Loading />;
  const live = (commit: Commit) =>
    Object.values(running)
      .filter(({ sha }) => sha === commit.sha)
      .map(({ service }) => SERVICE_TITLES[service]);
  return (
    <div className={LIST}>
      {chosen && !commits.some(({ sha }) => sha === chosen) && (
        <Choice
          type="radio"
          name="commit"
          checked
          onChange={() => {}}
          title={<code>{chosen.slice(0, 7)}</code>}
        >
          From the link that you followed
        </Choice>
      )}
      {commits.map((commit) => (
        <Choice
          key={commit.sha}
          type="radio"
          name="commit"
          checked={commit.sha === chosen}
          onChange={() => onChoose(commit.sha)}
          title={commit.message}
        >
          <code>{commit.sha.slice(0, 7)}</code> · by {commit.author} · <TimeAgo at={commit.at} />
          {live(commit).length > 0 && ` · live: ${live(commit).join(", ")}`}
        </Choice>
      ))}
    </div>
  );
}

export const DeployToStaging = () => <DeployPage environment="staging" />;
export const DeployToProduction = () => <DeployPage environment="production" />;
