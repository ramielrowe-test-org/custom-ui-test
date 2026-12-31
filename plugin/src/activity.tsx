import {
  Alert,
  Button,
  Cell,
  Duration,
  Link,
  Load,
  Loading,
  PersonName,
  Problem,
  Row,
  type Run,
  RunStatus,
  Status,
  Table,
  TimeAgo,
  useLiveData,
  useRepeat,
  useRun,
  useRunData,
} from "@github-custom-ui/sdk";
import { type ReactNode, useState } from "react";
import { ARTIFACTS, type EnvironmentName, LIVE_DATA } from "../../shared/config.ts";
import { count, type Report, readProgress, readReport } from "../../shared/report.ts";
import { describeRun, type Kind, type NamedRun, orUpdate, TITLES, useNamedRuns, useShop, useWorkflow } from "./data.ts";
import { Progress } from "./parts.tsx";

export const pageOf = (kind: Kind, runId: number) =>
  `/${kind === "deploy" ? "deployments" : "reports"}/${runId}`;

/** When only some jobs run again and then stop, the run still has the report of the attempt before. */
export const isFromBefore = (report: Report, { startedAt }: Run) =>
  startedAt !== null && Date.parse(report.finishedAt) < Date.parse(startedAt);

/** How many tests passed, or how far they are. */
export function TestResult({ run }: { run: NamedRun["run"] }) {
  const isRunning = run.state !== "completed";
  const report = useRunData(run.repo, run.id, {
    ...ARTIFACTS.report,
    parse: orUpdate(readReport),
  });
  const live = useLiveData(run, { name: LIVE_DATA.tests, parse: readProgress });
  if (isRunning) {
    const sum = (field: "done" | "total") =>
      live.data?.reduce((all, { value }) => all + value[field], 0) ?? 0;
    if (!sum("total")) return <RunStatus state={run.state} conclusion={run.conclusion} />;
    return (
      <span className="grid w-36 gap-1">
        <Progress label="Tests that are done" value={sum("done")} max={sum("total")} />
        <span className="text-muted text-xs">
          {sum("done")} of {sum("total")} done
        </span>
      </span>
    );
  }
  if (!report.data || isFromBefore(report.data, run))
    return <RunStatus state={run.state} conclusion={run.conclusion} />;
  const { all, failed, flaky } = count(report.data.collections);
  if (failed) return <Status tone="danger">{`${failed} of ${all} failed`}</Status>;
  if (run.conclusion !== "success") return <Status tone="danger">Incomplete</Status>;
  return <Status tone="success">{`${all} passed${flaky ? `, ${flaky} flaky` : ""}`}</Status>;
}

interface RunListProps {
  kind: Kind;
  environment?: EnvironmentName;
  /** Shows only the latest ones at first. */
  first: number;
  empty: string;
}

/** The latest deployments or test runs. */
export function RunList(props: RunListProps) {
  const workflow = useWorkflow(props.kind);
  if (workflow.data) return <KnownRunList {...props} workflowId={workflow.data.id} />;
  if (workflow.isLoading) return <Loading />;
  return (
    <Problem
      error={workflow.error ?? new Error("The repo does not have this workflow")}
      retry={workflow.refetch}
    />
  );
}

function KnownRunList({
  kind,
  environment,
  first,
  empty,
  workflowId,
}: RunListProps & { workflowId: number }) {
  const runs = useNamedRuns(workflowId, environment);
  const [limit, setLimit] = useState(first);
  const shown = runs.data?.slice(0, limit);
  const more = () => {
    setLimit(limit + 20);
    if (runs.hasMore && (runs.data?.length ?? 0) < limit + 20) runs.loadMore();
  };
  const isDeploy = kind === "deploy";
  const columns = [
    isDeploy ? "Deployment" : "Tests",
    ...(environment ? [] : ["Environment"]),
    "Result",
    "Started by",
    "When",
    "Took",
  ];
  return (
    <>
      <Problem error={runs.error} retry={runs.refetch} />
      {(runs.isLoading || (runs.data?.length === 0 && runs.isSearching)) && <Loading />}
      {runs.data?.length === 0 && !runs.isSearching && (
        <p className="text-muted">{runs.hasMore ? "There are no recent ones." : empty}</p>
      )}
      {shown && shown.length > 0 && (
        <Table columns={columns}>
          {shown.map(({ run, what, details, environment: name }) => (
            <Row key={run.id}>
              <Cell wide>
                <Link to={pageOf(kind, run.id)} className="font-semibold">
                  {isDeploy ? what : details === "all" ? "All tests" : details}
                </Link>
                {isDeploy && (
                  <span className="text-muted"> {details === "all" ? "all services" : details}</span>
                )}
              </Cell>
              {!environment && <Cell>{TITLES[name]}</Cell>}
              <Cell>
                {isDeploy ? (
                  <RunStatus state={run.state} conclusion={run.conclusion} />
                ) : (
                  <TestResult run={run} />
                )}
              </Cell>
              <Cell>
                <PersonName person={run.startedBy} />
              </Cell>
              <Cell>
                <TimeAgo at={run.createdAt} />
              </Cell>
              <Cell>{run.startedAt ? <Duration from={run.startedAt} to={run.completedAt} /> : ""}</Cell>
            </Row>
          ))}
        </Table>
      )}
      {(runs.hasMore || (runs.data?.length ?? 0) > limit) && (
        <Button onClick={more} disabled={runs.isLoadingMore}>
          Show older ones
        </Button>
      )}
    </>
  );
}

/** What is going on in an environment right now, with links to it. */
export function Ongoing({ environment }: { environment: EnvironmentName }) {
  return (["deploy", "test"] as const).map((kind) => (
    <OngoingOf key={kind} kind={kind} environment={environment} />
  ));
}

function OngoingOf({ kind, environment }: { kind: Kind; environment: EnvironmentName }) {
  const { data } = useWorkflow(kind);
  return data ? <OngoingRuns kind={kind} environment={environment} workflowId={data.id} /> : null;
}

function OngoingRuns({
  kind,
  environment,
  workflowId,
}: {
  kind: Kind;
  environment: EnvironmentName;
  workflowId: number;
}) {
  const runs = useNamedRuns(workflowId, environment);
  const active = runs.data?.filter(({ run }) => run.state !== "completed") ?? [];
  return active.map(({ run, what, details }) => (
    <p key={run.id} className="my-2 flex flex-wrap items-center gap-x-3 gap-y-1">
      <RunStatus state={run.state} conclusion={run.conclusion} />
      <Link to={pageOf(kind, run.id)}>
        {kind === "deploy" ? `Deploying ${what}: ${details}` : `Testing: ${details}`}
      </Link>
    </p>
  ));
}

/** The result of the latest finished test run of an environment. */
export function LatestTests({ environment }: { environment: EnvironmentName }) {
  const { data } = useWorkflow("test");
  return data ? <LatestTestsOf environment={environment} workflowId={data.id} /> : null;
}

function LatestTestsOf({ environment, workflowId }: { environment: EnvironmentName; workflowId: number }) {
  const runs = useNamedRuns(workflowId, environment);
  const latest = runs.data?.find(({ run }) => run.state === "completed");
  if (!runs.data || (!latest && runs.isSearching)) return null;
  if (!latest)
    return <span className="text-muted">{runs.hasMore ? "Not tested recently" : "Not tested yet"}</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2">
      <Link to={pageOf("test", latest.run.id)} className="text-inherit no-underline hover:underline">
        <TestResult run={latest.run} />
      </Link>
      <span className="text-muted">
        <TimeAgo at={latest.run.createdAt} />
      </span>
    </span>
  );
}

/** On the standard page of a run: the way to its page in the shop. */
export function RunLink({ run }: { run: NamedRun["run"] }) {
  const shop = useShop();
  const named = describeRun(run);
  const workflow = useWorkflow(named?.kind ?? "deploy");
  if (!named || run.repo.name !== shop.name || run.workflowId !== workflow.data?.id) return null;
  return (
    <Link to={pageOf(named.kind, run.id)}>
      {named.kind === "deploy" ? "Show the deployment" : "Show the report"}
    </Link>
  );
}

/** Loads one deploy run or test run, and says so if the run is something else. */
export function LoadRun({
  kind,
  runId,
  children,
}: {
  kind: Kind;
  runId: number;
  children: (named: NamedRun) => ReactNode;
}) {
  const run = useRun(useShop(), runId);
  const workflow = useWorkflow(kind);
  const isOurs = run.data !== undefined && run.data.workflowId === workflow.data?.id;
  const named = run.data && isOurs ? describeRun(run.data) : null;
  // For a moment after the start, GitHub gives the run the name of its workflow.
  const isNew = isOurs && named === null && run.data?.state !== "completed";
  useRepeat(isNew, 2_000, run.refetch);
  return (
    <Load from={run}>
      {() => {
        if (named?.kind === kind) return children(named);
        if (isNew || workflow.isLoading) return <Loading />;
        if (workflow.error) return <Problem error={workflow.error} retry={workflow.refetch} />;
        return (
          <Alert>
            {kind === "deploy" ? "This run is no deployment" : "This run is no test run"} of the shop.
          </Alert>
        );
      }}
    </Load>
  );
}
