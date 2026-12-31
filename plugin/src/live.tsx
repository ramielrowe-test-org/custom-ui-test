import { Card, CommitLink, Link, Loading, Problem, TimeAgo } from "@github-custom-ui/sdk";
import type { ReactNode } from "react";
import { type EnvironmentName, SERVICES, type Service } from "../../shared/config.ts";
import { ownerOf, type Running } from "../../shared/deployments.ts";
import { LatestTests, Ongoing, pageOf } from "./activity.tsx";
import { type Deployed, TITLES, useEnvironment, useNewer, usePullRequests, useShop } from "./data.ts";
import { ButtonLink, Header, PullRequestLink, SERVICE_TITLES, SourceTag } from "./parts.tsx";

/** Which pull request has the environment, or that it runs `main`. */
export function Owner({
  running,
  environment,
}: {
  running: Running<Deployed>;
  environment: EnvironmentName;
}) {
  const owner = ownerOf(running);
  if (Object.keys(running).length === 0) return <span className="text-muted">Nothing is deployed yet</span>;
  if (!owner) return <span className="text-muted">Runs only main</span>;
  return (
    <span className="wrap-anywhere">
      <PullRequestLink number={owner.number}>PR #{owner.number}</PullRequestLink> has{" "}
      {TITLES[environment].toLowerCase()}: {owner.title}
    </span>
  );
}

/** Says when there is something newer than what is live. */
export function Newer({ release }: { release: Deployed }) {
  return release.source.type === "main" ? (
    <NewerOnMain release={release} />
  ) : (
    <NewerInPullRequest release={release} number={release.source.number} />
  );
}

const Hint = ({ children }: { children: ReactNode }) => (
  <span className="text-attention text-sm">{children}</span>
);

function NewerOnMain({ release: { service, sha } }: { release: Deployed }) {
  const { data } = useNewer(useShop(), sha, "main");
  if (!data?.files.some((file) => file.startsWith(`services/${service}/`))) return null;
  return <Hint>main has a newer version</Hint>;
}

function NewerInPullRequest({ release, number }: { release: Deployed; number: number }) {
  const { data } = usePullRequests(useShop());
  const pull = data?.find((pull) => pull.number === number);
  return pull && pull.sha !== release.sha ? <Hint>The pull request has newer commits</Hint> : null;
}

/** A short view of an environment, for the overview. */
export function EnvironmentCard({ environment }: { environment: EnvironmentName }) {
  const { running, error, refetch } = useEnvironment(environment);
  const title = TITLES[environment];
  return (
    <Card aria-label={title} className="bg-background p-5">
      <Header
        actions={
          <>
            <ButtonLink to={`/test/${environment}`}>Run tests</ButtonLink>
            <ButtonLink primary to={`/deploy/${environment}`}>
              Deploy
            </ButtonLink>
          </>
        }
      >
        <h2>
          <Link to={`/${environment}`} className="text-inherit no-underline hover:underline">
            {title}
          </Link>
        </h2>
      </Header>
      <Problem error={error} retry={refetch} />
      {!running && !error && <Loading />}
      {running && (
        <>
          <p className="mt-0 mb-3">
            <Owner running={running} environment={environment} />
          </p>
          <ul className="divide-y rounded-box border">
            {SERVICES.map((service) => (
              <li key={service} className="px-4 py-3">
                <ServiceLine service={service} release={running[service]} />
              </li>
            ))}
          </ul>
        </>
      )}
      <Ongoing environment={environment} />
      <p className="mt-4 flex flex-wrap gap-x-2">
        <span className="font-semibold">Tests</span> <LatestTests environment={environment} />
      </p>
    </Card>
  );
}

function ServiceLine({ service, release }: { service: Service; release: Deployed | undefined }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="w-20 font-semibold">{SERVICE_TITLES[service]}</span>
      {release ? (
        <>
          <span className="tabular-nums">{release.version}</span>
          <SourceTag source={release.source} />
          <span className="ms-auto text-muted text-sm">
            <TimeAgo at={release.at} />
          </span>
          <Newer release={release} />
        </>
      ) : (
        <span className="text-muted">Not deployed</span>
      )}
    </div>
  );
}

/** Everything about a service that is live. */
export function ServiceCard({
  environment,
  service,
  release,
}: {
  environment: EnvironmentName;
  service: Service;
  release: Deployed | undefined;
}) {
  const shop = useShop();
  return (
    <Card aria-label={SERVICE_TITLES[service]} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="m-0">{SERVICE_TITLES[service]}</h2>
        {release && <SourceTag source={release.source} />}
      </div>
      {release ? (
        <>
          <p className="m-0 text-2xl tabular-nums wrap-anywhere">{release.version}</p>
          <p className="m-0 wrap-anywhere">
            <CommitLink repo={shop} sha={release.sha} /> {release.message}
          </p>
          <p className="m-0 text-muted text-sm">
            Deployed <TimeAgo at={release.at} /> by {release.requestedBy}
            {release.note && <span className="wrap-anywhere">: {release.note}</span>}
          </p>
          <Newer release={release} />
        </>
      ) : (
        <p className="m-0 text-muted">Not deployed yet</p>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2">
        <ButtonLink to={`/deploy/${environment}`} search={{ services: service }}>
          Deploy only this
        </ButtonLink>
        {release?.runId && <Link to={pageOf("deploy", release.runId)}>Details</Link>}
      </div>
    </Card>
  );
}
