import {
  Alert,
  Button,
  defineFilters,
  Field,
  Input,
  Link,
  Loading,
  Problem,
  params as param,
  useFilters,
  useNavigate,
  useRepo,
  useStartWorkflow,
} from "@github-custom-ui/sdk";
import { useState } from "react";
import catalog from "../../shared/catalog.json";
import {
  COLLECTIONS,
  DEFAULT_TIME_LIMIT,
  type EnvironmentName,
  LEVELS,
  type Level,
  MAX_RETRIES,
  SERVICES,
  type TestInput,
} from "../../shared/config.ts";
import { TITLES, useEnvironment, useShop, useWhyNot, useWorkflow } from "./data.ts";
import { Choice, Section, Segments, Submit } from "./form.tsx";
import { EnvironmentPage, SERVICE_TITLES, SourceTag, Tag } from "./parts.tsx";

const filters = defineFilters({
  /** Separated by commas. All of them without this. */
  collections: param.text(),
  level: param.choice(LEVELS, "full"),
  match: param.text(""),
  retries: param.number(0),
  limit: param.number(DEFAULT_TIME_LIMIT),
});

const LEVEL_NAMES: Record<Level, string> = { full: "All tests", critical: "Only critical tests" };

function TestPage({ environment }: { environment: EnvironmentName }) {
  const repo = useRepo(useShop());
  const workflow = useWorkflow("test");
  const error = repo.error ?? workflow.error;
  return (
    <EnvironmentPage environment={environment}>
      <h1>Test {TITLES[environment].toLowerCase()}</h1>
      <Problem error={error} />
      {!error && (repo.isLoading || workflow.isLoading) && <Loading />}
      {repo.data && workflow.data && (
        <Form environment={environment} workflowId={workflow.data.id} branch={repo.data.defaultBranch} />
      )}
      {!workflow.isLoading && !workflow.error && !workflow.data && (
        <Alert>The repo has no workflow with tests.</Alert>
      )}
    </EnvironmentPage>
  );
}

function Form({
  environment,
  workflowId,
  branch,
}: {
  environment: EnvironmentName;
  workflowId: number;
  branch: string;
}) {
  const shop = useShop();
  const [options, change] = useFilters(filters);
  const [note, setNote] = useState("");
  // The address follows these. If it held them, the cursor would jump, and a number could not be half typed.
  const [match, setMatch] = useState(options.match);
  const [limitText, setLimitText] = useState(String(options.limit));
  const limit = Number(limitText);
  const live = useEnvironment(environment);
  const whyNot = useWhyNot(workflowId, branch);
  const start = useStartWorkflow();
  const navigate = useNavigate();

  const chosen =
    options.collections === undefined
      ? COLLECTIONS.map(({ id }) => id)
      : COLLECTIONS.map(({ id }) => id).filter((id) => options.collections?.split(",").includes(id));
  const setCollections = (ids: string[]) =>
    change({ collections: ids.length === COLLECTIONS.length ? undefined : ids.join(",") || "none" });
  const fits = ({ title, critical }: { title: string; critical: boolean }) =>
    (options.level === "full" || critical) && title.toLowerCase().includes(match.trim().toLowerCase());
  const tests = catalog.filter((test) => chosen.some((id) => id === test.collection) && fits(test));
  const hasSpeed = chosen.includes("speed");
  const isGoodLimit = limitText.trim() !== "" && Number.isInteger(limit) && limit >= 1 && limit <= 10_000;
  const retries = Math.min(Math.max(Math.trunc(options.retries), 0), MAX_RETRIES);
  const isEmpty = live.running !== undefined && Object.keys(live.running).length === 0;
  const isBlocked =
    tests.length === 0 ||
    isEmpty ||
    (hasSpeed && !isGoodLimit) ||
    start.isRunning ||
    start.isSwitchedOff ||
    whyNot.data !== null;

  const run = async () => {
    const result = await start.run({
      repo: shop,
      workflowId,
      ref: branch,
      inputs: {
        environment,
        collections: chosen.length === COLLECTIONS.length ? "all" : chosen.join(","),
        level: options.level,
        match: match.trim(),
        retries,
        time_limit: isGoodLimit ? limit : DEFAULT_TIME_LIMIT,
        note: note.trim(),
      } satisfies Partial<Record<TestInput, unknown>>,
    });
    if (result.ok) navigate({ to: `/reports/${result.data.runId}` });
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!isBlocked) void run();
      }}
    >
      {whyNot.data && <Alert>{whyNot.data}</Alert>}
      <Problem error={whyNot.error} retry={whyNot.refetch} />
      <Problem error={live.error} retry={live.refetch} />
      {isEmpty && (
        <Alert>
          Nothing is deployed to {environment} yet.{" "}
          <Link to={`/deploy/${environment}`}>Deploy something first</Link>
        </Alert>
      )}
      {live.running && !isEmpty && (
        <p className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="text-muted">Tests what is live now:</span>
          {SERVICES.flatMap((service) => live.running?.[service] ?? []).map(
            ({ service, version, source }) => (
              <span key={service}>
                {SERVICE_TITLES[service]} {version} <SourceTag source={source} />
              </span>
            ),
          )}
        </p>
      )}

      <Section title="What do you want to test?">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {COLLECTIONS.map(({ id, title, description }) => {
            const count = catalog.filter((test) => test.collection === id && fits(test)).length;
            return (
              <Choice
                key={id}
                type="checkbox"
                name="collection"
                checked={chosen.includes(id)}
                onChange={() =>
                  setCollections(
                    COLLECTIONS.map(({ id }) => id).filter((each) => chosen.includes(each) !== (each === id)),
                  )
                }
                title={
                  <span className="flex items-center justify-between gap-2">
                    {title} <Tag>{count === 1 ? "1 test" : `${count} tests`}</Tag>
                  </span>
                }
              >
                {description}
              </Choice>
            );
          })}
        </div>
      </Section>

      <Section title="How thorough?">
        <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
          <Segments
            name="level"
            label="How thorough"
            value={options.level}
            options={LEVELS.toReversed().map((level) => [level, LEVEL_NAMES[level]] as const)}
            onChange={(level) => change({ level })}
          />
          <Field label="Only tests with this in their name">
            <Input
              type="search"
              value={match}
              maxLength={100}
              placeholder="such as shipping"
              onChange={({ target }) => {
                setMatch(target.value);
                change({ match: target.value });
              }}
              // It looks like a search, so Enter must not start the tests.
              onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
            />
          </Field>
        </div>
        <details className="mt-4">
          <summary className="cursor-pointer text-accent">
            {tests.length === 1
              ? "Show the test that will run"
              : `Show the ${tests.length} tests that will run`}
          </summary>
          <ul className="mt-2 columns-1 gap-8 text-sm md:columns-2">
            {tests.map(({ collection, title, critical }) => (
              <li key={`${collection} ${title}`} className="mb-1 break-inside-avoid">
                {title} {critical && <Tag>Critical</Tag>}
              </li>
            ))}
          </ul>
        </details>
      </Section>

      <Section title="When something fails">
        <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
          <div className="grid gap-1 text-sm">
            Try a failed test again
            <Segments
              name="retries"
              label="Try a failed test again"
              value={retries}
              options={Array.from({ length: MAX_RETRIES + 1 }, (_, times) => [
                times,
                ["Never", "Once", "Twice"][times] ?? `${times} times`,
              ])}
              onChange={(retries) => change({ retries })}
            />
          </div>
          {hasSpeed && (
            <Field label="Slowest answer in the speed tests, in milliseconds">
              <Input
                type="number"
                min={1}
                max={10_000}
                step={1}
                value={limitText}
                onChange={({ target }) => {
                  setLimitText(target.value);
                  const limit = target.valueAsNumber;
                  if (Number.isInteger(limit) && limit >= 1 && limit <= 10_000) change({ limit });
                }}
              />
            </Field>
          )}
        </div>
      </Section>

      <Field label="Why are you testing? (optional)" className="max-w-xl">
        <Input value={note} maxLength={500} onChange={({ target }) => setNote(target.value)} />
      </Field>
      <Problem error={start.error} />
      <Submit
        summary={
          tests.length === 0
            ? "No test fits these options"
            : hasSpeed && !isGoodLimit
              ? "The slowest answer has to be from 1 to 10,000 milliseconds"
              : `${tests.length === 1 ? "1 test" : `${tests.length} tests`} against ${environment}`
        }
      >
        <Button type="submit" variant="primary" disabled={isBlocked}>
          {start.isRunning ? "Starting…" : "Run tests"}
        </Button>
      </Submit>
    </form>
  );
}

export const TestStaging = () => <TestPage environment="staging" />;
export const TestProduction = () => <TestPage environment="production" />;
