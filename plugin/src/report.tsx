import {
  Alert,
  Card,
  Cell,
  Duration,
  defineFilters,
  Link,
  Load,
  Loading,
  type PageProps,
  PersonName,
  Problem,
  params as param,
  Row,
  type Run,
  RunStatus,
  Status,
  Table,
  TextFilter,
  TimeAgo,
  useFilters,
  useLiveData,
  useRunData,
} from "@github-custom-ui/sdk";
import { useId } from "react";
import { ARTIFACTS, COLLECTIONS, type EnvironmentName, LIVE_DATA, SERVICES } from "../../shared/config.ts";
import {
  type Attempt,
  type CollectionSummary,
  count,
  missingFrom,
  type Options,
  type Report,
  readDetails,
  readProgress,
  readReport,
  type Sent,
  type Tested,
  type TestStatus,
  type TestSummary,
  type Totals,
} from "../../shared/report.ts";
import { isFromBefore, LoadRun } from "./activity.tsx";
import { type NamedRun, orUpdate, TITLES, useEnvironment } from "./data.ts";
import { CancelRun, LogsLink } from "./deployment.tsx";
import { Segments } from "./form.tsx";
import { ButtonLink, cx, Facts, Header, Note, Progress, SERVICE_TITLES, SourceTag, Tag, titleOfService } from "./parts.tsx";

const filters = defineFilters({
  show: param.choice(["all", "failed", "flaky"], "all"),
  search: param.text(),
  /** The test whose details are open. */
  test: param.text(),
});

const NAMES: Record<TestStatus, string> = {
  passed: "Passed",
  flaky: "Flaky",
  failed: "Failed",
  skipped: "Skipped",
};
const TONES = { passed: "success", flaky: "attention", failed: "danger", skipped: "neutral" } as const;

const time = (milliseconds: number) =>
  milliseconds < 1000 ? `${milliseconds} ms` : `${(milliseconds / 1000).toFixed(1)} s`;
const titleOf = (id: string) => COLLECTIONS.find((collection) => collection.id === id)?.title ?? id;

export function ReportPage({ params }: PageProps<"/reports/$runId">) {
  return (
    <LoadRun kind="test" runId={Number(params.runId)}>
      {(named) => <ReportOf key={named.run.id} {...named} />}
    </LoadRun>
  );
}

function ReportOf({ run, environment }: NamedRun) {
  const report = useRunData(run.repo, run.id, {
    ...ARTIFACTS.report,
    parse: orUpdate(readReport),
  });
  const isRunning = run.state !== "completed";
  // While a run goes on again, the report is from the attempt before.
  const isOld = report.data && isFromBefore(report.data, run);
  const data = isRunning || isOld ? undefined : report.data;
  return (
    <>
      <p className="mb-1 text-muted text-sm">
        <Link to="/">Overview</Link> / <Link to={`/${environment}`}>{TITLES[environment]}</Link> / Test run
      </p>
      <Header
        actions={
          <>
            <CancelRun run={run} what="these tests" />
            {data && (
              <ButtonLink to={`/test/${environment}`} search={asSearch(data.options)}>
                Run these again
              </ButtonLink>
            )}
          </>
        }
      >
        <h1>Tests of {environment}</h1>
        <RunStatus state={run.state} conclusion={run.conclusion} />
      </Header>
      <Facts>
        <PersonName person={run.startedBy} />
        <TimeAgo at={run.createdAt} />
        {run.startedAt && <Duration from={run.startedAt} to={run.completedAt} />}
        <LogsLink run={run} />
      </Facts>
      {isRunning && <Running run={run} />}
      {!isRunning && <Problem error={report.error} retry={report.refetch} />}
      {!isRunning && report.isLoading && <Loading />}
      {!isRunning && (report.data === null || isOld) && (
        <p className="text-muted">
          {run.attempt > 1 ? "This attempt" : "This run"} has no report. The logs say why.
        </p>
      )}
      {data && <Results run={run} report={data} />}
    </>
  );
}

const asSearch = ({ collections, level, match, retries, timeLimit }: Options) => ({
  collections: COLLECTIONS.every(({ id }) => collections.includes(id)) ? undefined : collections.join(","),
  level,
  match,
  retries: String(retries),
  limit: String(timeLimit),
});

/** The progress of each collection, from the jobs themselves. */
function Running({ run }: { run: Run }) {
  const live = useLiveData(run, { name: LIVE_DATA.tests, parse: readProgress });
  if (!live.data?.length)
    return <p className="text-muted">The tests are starting. The results appear here when they are done.</p>;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {COLLECTIONS.map(({ id, title }) => {
        const progress = live.data?.find(({ value }) => value.collection === id)?.value;
        if (!progress) return null;
        const { done, total, failed, current } = progress;
        return (
          <Card key={id} aria-label={title} className="grid gap-2">
            <h2 className="m-0">{title}</h2>
            <Progress label={title} value={done} max={total} failed={failed > 0} />
            <p className="m-0 text-muted text-sm">
              {done} of {total} done{failed > 0 && `, ${failed} failed`}
              {current && <span className="block">Now: {current}</span>}
            </p>
          </Card>
        );
      })}
    </div>
  );
}

function Results({ run, report }: { run: Run; report: Report }) {
  const [{ show, search }, change] = useFilters(filters);
  const totals = count(report.collections);
  const missing = missingFrom(report);
  const fits = ({ status, title }: TestSummary) =>
    (show === "all" || status === show) && title.toLowerCase().includes((search ?? "").toLowerCase());
  const collections = report.collections.flatMap((collection) => {
    const tests = collection.tests.filter(fits);
    return tests.length > 0 ? [{ collection, tests }] : [];
  });
  return (
    <>
      <Note>{report.note}</Note>
      <Summary totals={totals} />
      {missing.length > 0 && (
        <Alert>These ended without results: {missing.map(titleOf).join(", ")}. The logs say why.</Alert>
      )}
      <TestedVersions environment={report.environment} tested={report.tested} />
      <Used options={report.options} />
      <div className="mt-8 mb-4 flex flex-wrap items-end gap-x-6 gap-y-3">
        <Segments
          name="show"
          label="Which tests to show"
          value={show}
          options={[
            ["all", `All ${totals.all}`],
            ["failed", `Failed ${totals.failed}`],
            ["flaky", `Flaky ${totals.flaky}`],
          ]}
          onChange={(show) => change({ show })}
        />
        <TextFilter label="Find a test" value={search} onChange={(search) => change({ search })} />
      </div>
      {collections.length === 0 && <p className="text-muted">No test fits.</p>}
      {collections.map(({ collection, tests }) => (
        <Collection key={collection.id} run={run} collection={collection} shown={tests} />
      ))}
    </>
  );
}

/** The parts of a whole, with a name for each, so that nobody has to know the colors. */
function Summary({ totals }: { totals: Totals }) {
  const parts = [
    ["passed", "bg-success"],
    ["flaky", "bg-attention"],
    ["failed", "bg-danger"],
    ["skipped", "bg-muted"],
  ] as const;
  const shown = parts.filter(([status]) => totals[status] > 0);
  return (
    <div className="my-4">
      <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
        {shown.map(([status, color]) => (
          <div key={status} className={color} style={{ flexGrow: totals[status] }} />
        ))}
      </div>
      <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
        {shown.map(([status]) => (
          <Status key={status} tone={TONES[status]}>
            {`${totals[status]} ${NAMES[status].toLowerCase()}`}
          </Status>
        ))}
      </p>
    </div>
  );
}

function TestedVersions({ environment, tested }: { environment: EnvironmentName; tested: Tested }) {
  const { running } = useEnvironment(environment);
  const hasChanged =
    running && SERVICES.some((service) => running[service]?.deploymentId !== tested[service]?.deploymentId);
  return (
    <div className="my-4 flex flex-wrap items-center gap-x-5 gap-y-2">
      <span className="text-muted">Tested:</span>
      {SERVICES.map((service) => {
        const release = tested[service];
        return (
          <span key={service}>
            {SERVICE_TITLES[service]}{" "}
            {release ? (
              <>
                {release.version} <SourceTag source={release.source} />
              </>
            ) : (
              <span className="text-muted">was not deployed</span>
            )}
          </span>
        );
      })}
      {hasChanged && <span className="text-attention">{TITLES[environment]} has changed since</span>}
    </div>
  );
}

function Used({ options: { level, match, retries, timeLimit, collections } }: { options: Options }) {
  const used = [
    level === "critical" && "Only critical tests",
    match && `Only “${match}”`,
    retries > 0 && `Up to ${retries} ${retries === 1 ? "retry" : "retries"}`,
    collections.includes("speed") && `Limit ${timeLimit} ms`,
  ].filter((text) => typeof text === "string" && text !== "");
  if (used.length === 0) return null;
  return (
    <p className="flex flex-wrap gap-2">
      {used.map((text) => (
        <Tag key={String(text)}>{text}</Tag>
      ))}
    </p>
  );
}

function Collection({
  run,
  collection,
  shown,
}: {
  run: Run;
  collection: CollectionSummary;
  shown: TestSummary[];
}) {
  const failed = collection.tests.filter(({ status }) => status === "failed").length;
  const slowest = Math.max(...collection.tests.map(({ milliseconds }) => milliseconds), 1);
  return (
    <section className="mb-6">
      <h2 className="flex flex-wrap items-baseline gap-x-3">
        {titleOf(collection.id)}
        <span className={cx("font-normal text-sm", failed ? "text-danger" : "text-muted")}>
          {failed
            ? `${failed} of ${collection.tests.length} failed`
            : `${collection.tests.length} ${collection.tests.length === 1 ? "test" : "tests"}`}{" "}
          · {time(collection.milliseconds)}
        </span>
      </h2>
      <ul className="divide-y rounded-box border">
        {shown.map((test) => (
          <Test key={test.id} run={run} test={test} slowest={slowest} />
        ))}
      </ul>
    </section>
  );
}

function Test({ run, test, slowest }: { run: Run; test: TestSummary; slowest: number }) {
  const [{ test: open }, change] = useFilters(filters);
  const isOpen = open === test.id;
  const id = useId();
  return (
    <li>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={id}
        onClick={() => change({ test: isOpen ? undefined : test.id })}
        className="grid w-full cursor-pointer grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-2.5 text-start hover:bg-raised sm:grid-cols-[5.5rem_1fr_auto_9rem]"
      >
        <Status tone={TONES[test.status]}>{NAMES[test.status]}</Status>
        <span className="col-span-2 min-w-0 wrap-anywhere sm:col-span-1">
          {test.title}
          {test.error && <span className="block text-danger text-sm">{test.error}</span>}
        </span>
        <span className="hidden gap-2 sm:flex">
          {test.critical && <Tag>Critical</Tag>}
          <Tag>{titleOfService(test.service)}</Tag>
        </span>
        <span className="hidden items-center gap-2 text-muted text-sm tabular-nums sm:flex">
          <span className="h-1 flex-1">
            <span
              className="block h-full rounded-full bg-border"
              style={{ width: `${(test.milliseconds / slowest) * 100}%` }}
            />
          </span>
          <span className="w-14 text-end">{time(test.milliseconds)}</span>
        </span>
      </button>
      <div id={id} hidden={!isOpen} className="border-t bg-raised px-4 py-4">
        {isOpen && <Details run={run} test={test} />}
      </div>
    </li>
  );
}

/** Loaded only when someone opens the test. */
function Details({ run, test }: { run: Run; test: TestSummary }) {
  const details = useRunData(run.repo, run.id, {
    artifact: ARTIFACTS.report.artifact,
    file: `details/${test.id}.json`,
    parse: readDetails,
  });
  return (
    <Load from={details}>
      {(data) =>
        data ? (
          <div className="grid gap-8">
            {data.attempts.map((attempt, index) => (
              <AttemptDetails
                key={index}
                attempt={attempt}
                number={data.attempts.length > 1 ? index + 1 : null}
              />
            ))}
          </div>
        ) : (
          <p className="m-0 text-muted">The details are gone.</p>
        )
      }
    </Load>
  );
}

function AttemptDetails({
  attempt: { steps, requests, error, milliseconds },
  number,
}: {
  attempt: Attempt;
  number: number | null;
}) {
  return (
    <div className="grid min-w-0 gap-4">
      {number !== null && (
        <h3 className="m-0">
          Attempt {number}: {error ? "failed" : "passed"} after {time(milliseconds)}
        </h3>
      )}
      {error && (
        <div>
          <p className="m-0 text-danger wrap-anywhere">{error.message}</p>
          {error.at && <p className="m-0 text-muted text-sm">at {error.at}</p>}
          {error.expected !== null && error.actual !== null && (
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <Value title="Expected" value={error.expected} color="border-success" />
              <Value title="Got" value={error.actual} color="border-danger" />
            </div>
          )}
        </div>
      )}
      {steps.length > 0 && (
        <div>
          <h3 className="mt-0">Steps</h3>
          <ol className="grid gap-1">
            {steps.map(({ title, milliseconds, failed }, index) => (
              <li key={index} className="flex flex-wrap gap-x-3">
                <Status tone={failed ? "danger" : "success"}>{failed ? "Failed" : "Done"}</Status>
                <span className="wrap-anywhere">{title}</span>
                <span className="text-muted">{time(milliseconds)}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {requests.length > 0 && <Requests requests={requests} />}
    </div>
  );
}

const Value = ({ title, value, color }: { title: string; value: string; color: string }) => (
  <div className="min-w-0">
    <span className="text-muted text-sm">{title}</span>
    <pre
      className={cx(
        "m-0 max-h-60 overflow-auto whitespace-pre-wrap border-s-3 bg-background p-2 wrap-anywhere",
        color,
      )}
    >
      {value}
    </pre>
  </div>
);

const Requests = ({ requests }: { requests: Sent[] }) => (
  <div className="min-w-0">
    <h3 className="mt-0">Requests</h3>
    <div className="max-h-80 overflow-y-auto">
      <Table columns={["To", "Request", "Answer", "Took"]}>
        {requests.map(({ service, method, path, status, milliseconds }, index) => (
          <Row key={index}>
            <Cell>{titleOfService(service)}</Cell>
            <Cell wide>
              <code>
                {method} {path}
              </code>
            </Cell>
            <Cell>{status ?? <span className="text-danger">None</span>}</Cell>
            <Cell>{time(milliseconds)}</Cell>
          </Row>
        ))}
      </Table>
    </div>
  </div>
);
