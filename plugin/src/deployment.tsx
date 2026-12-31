import {
  Alert,
  Card,
  CommitLink,
  Confirm,
  Duration,
  type Job,
  Link,
  Loading,
  type PageProps,
  PersonName,
  Problem,
  type Run,
  RunStatus,
  TimeAgo,
  useCancelRun,
  useJobs,
  useLiveData,
  useRepeat,
  useRepo,
  useRunData,
} from "@github-custom-ui/sdk";
import { number, object, oneOf, text } from "../../shared/checks.ts";
import { SERVICES, type Service } from "../../shared/config.ts";
import { nameOf, type Plan, type PlannedTarget, readPlan } from "../../shared/deployments.ts";
import { LoadRun } from "./activity.tsx";
import { type NamedRun, TITLES, useShop } from "./data.ts";
import {
  ButtonLink,
  Facts,
  Header,
  Note,
  Progress,
  PullRequestLink,
  SERVICE_TITLES,
  SourceTag,
} from "./parts.tsx";

interface Phase {
  service: Service;
  phase: string;
  done: number;
  total: number;
}

function readPhase(data: unknown): Phase {
  const phase = object(data);
  return {
    service: oneOf(phase.service, SERVICES),
    phase: text(phase.phase),
    done: number(phase.done),
    total: number(phase.total),
  };
}

export function useCanWrite(): boolean {
  const { data } = useRepo(useShop());
  return data !== undefined && !data.archived && !["read", "triage"].includes(data.access);
}

/** Stops a run that is going on, after a question. */
export function CancelRun({ run, what }: { run: Run; what: string }) {
  const cancel = useCancelRun();
  const canWrite = useCanWrite();
  if (run.state === "completed" || !canWrite || cancel.isSwitchedOff) return null;
  return (
    <>
      <Confirm
        action="Cancel"
        question={`Stop ${what}?`}
        disabled={cancel.isRunning}
        onConfirm={() => cancel.run({ repo: run.repo, runId: run.id })}
      />
      <Problem error={cancel.error} />
    </>
  );
}

/** The run on its standard page, which has the logs. */
export const LogsLink = ({ run }: { run: Run }) => (
  <Link to="/repos/$owner/$name/runs/$runId" params={{ ...repoOf(run), runId: String(run.id) }}>
    Jobs and logs
  </Link>
);
const repoOf = ({ repo: { owner, name } }: Run) => ({ owner, name });

export function DeploymentPage({ params }: PageProps<"/deployments/$runId">) {
  return (
    <LoadRun kind="deploy" runId={Number(params.runId)}>
      {(named) => <Deployment {...named} />}
    </LoadRun>
  );
}

function Deployment({ run, environment, what }: NamedRun) {
  const plan = useRunData(run.repo, run.id, { artifact: "deployment", file: "plan.json", parse: readPlan });
  const jobs = useJobs(run.repo, run.id, { attempt: run.attempt });
  const isRunning = run.state !== "completed";
  // GitHub does not report the steps of a job.
  useRepeat(isRunning, 10_000, jobs.refetch);
  return (
    <>
      <p className="mb-1 text-muted text-sm">
        <Link to="/">Overview</Link> / <Link to={`/${environment}`}>{TITLES[environment]}</Link> / Deployment
      </p>
      <Header actions={<CancelRun run={run} what="this deployment" />}>
        <h1>
          {what} to {environment}
        </h1>
        <RunStatus state={run.state} conclusion={run.conclusion} />
      </Header>
      <Facts>
        {plan.data ? <span>by {plan.data.requestedBy}</span> : <PersonName person={run.startedBy} />}
        <TimeAgo at={run.createdAt} />
        {run.startedAt && <Duration from={run.startedAt} to={run.completedAt} />}
        <LogsLink run={run} />
      </Facts>
      <Problem error={plan.error} retry={plan.refetch} />
      <Problem error={jobs.error} retry={jobs.refetch} />
      {plan.isLoading && <Loading />}
      {plan.data ? (
        <Planned run={run} plan={plan.data} jobs={jobs.data ?? []} />
      ) : (
        !plan.isLoading && (
          <p className="text-muted">
            {!isRunning
              ? "This deployment ended before it had a plan. The logs say why."
              : run.state === "running"
                ? "Working out what goes where…"
                : "Waiting to start…"}
          </p>
        )
      )}
    </>
  );
}

function Planned({ run, plan, jobs }: { run: Run; plan: Plan; jobs: Job[] }) {
  const live = useLiveData(run, { name: "deploy", parse: readPhase });
  const { source, environment, services } = plan;
  if (plan.refused !== null) {
    const again =
      source.type === "pull_request" ? { from: "pull", pull: String(source.number) } : { from: "main" };
    return (
      <>
        <Alert>Nothing was deployed. {plan.refused}.</Alert>
        <Note>{plan.note}</Note>
        <ButtonLink to={`/deploy/${environment}`} search={{ ...again, services: services.join(",") }}>
          Change it and try again
        </ButtonLink>
      </>
    );
  }
  return (
    <>
      {source.type === "pull_request" && (
        <p>
          <PullRequestLink number={source.number}>#{source.number}</PullRequestLink> {source.title}{" "}
          <span className="text-muted">on {source.branch}</span>
        </p>
      )}
      <Note>{plan.note}</Note>
      <div className="my-6 grid gap-4 md:grid-cols-3">
        {plan.targets.map((target) => (
          <TargetCard
            key={target.service}
            run={run}
            plan={plan}
            target={target}
            job={jobs.find(({ name }) => name === `Deploy ${target.service}`)}
            phase={live.data?.find(({ value }) => value.service === target.service)?.value}
          />
        ))}
      </div>
    </>
  );
}

function TargetCard({
  run,
  plan,
  target,
  job,
  phase,
}: {
  run: Run;
  plan: Plan;
  target: PlannedTarget;
  job: Job | undefined;
  phase: Phase | undefined;
}) {
  const { service, sha, source, version, message, why, from } = target;
  const isActive = run.state !== "completed" && job?.state !== "completed";
  const step = job?.steps.find(({ state }) => state === "running");
  const failed = job?.steps.find(({ conclusion }) => conclusion === "failure");
  // The first one stops when something newer was deployed, and the other one can fail when the version is live already.
  const isUnsure = ["Create the deployment", "Record the result"].includes(failed?.name ?? "");
  const isLive = job?.conclusion === "success";
  const done = job?.steps.filter(({ state }) => state === "completed").length ?? 0;
  return (
    <Card aria-label={SERVICE_TITLES[service]} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="m-0">{SERVICE_TITLES[service]}</h2>
        <SourceTag source={source} />
        {job && (
          <span className="ms-auto">
            <RunStatus state={job.state} conclusion={job.conclusion} />
          </span>
        )}
      </div>
      <p className="m-0 text-xl tabular-nums wrap-anywhere">
        {from && from.version !== version && <span className="text-muted">{from.version} → </span>}
        {version}
      </p>
      <p className="m-0 wrap-anywhere">
        <CommitLink repo={run.repo} sha={sha} /> {message}
      </p>
      {why === "returned" && (
        <p className="m-0 text-muted text-sm">
          {isLive ? "Went" : isActive ? "Goes" : "Should have gone"} back to main, because its pull request
          lost {plan.environment}.
        </p>
      )}
      {isActive && job && (
        <div className="grid gap-1 text-muted text-sm">
          <Progress
            label={`${SERVICE_TITLES[service]} progress`}
            value={phase ? phase.done : done}
            max={phase ? phase.total : job.steps.length || 1}
          />
          <span>
            {phase
              ? `${phase.phase}${phase.total > 1 ? ` ${phase.done} of ${phase.total}` : ""}`
              : (step?.name ?? "Waiting for a runner")}
          </span>
        </div>
      )}
      {failed && (
        <p className="m-0 text-danger">
          Failed at “{failed.name}”.{" "}
          {isUnsure ? `See ${plan.environment} for what is live.` : from && `${from.version} stayed live.`}
        </p>
      )}
      {from && isLive && from.sha !== sha && (
        <p className="mt-auto mb-0 text-muted text-sm">
          Before: {from.version} from {nameOf(from.source)}
          {from.source.type === "main" && (
            <>
              {" · "}
              <Link
                to={`/deploy/${plan.environment}`}
                search={{ from: "commit", commit: from.sha, services: service }}
              >
                Go back to it
              </Link>
            </>
          )}
        </p>
      )}
    </Card>
  );
}
