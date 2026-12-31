import { Loading, Problem } from "@github-custom-ui/sdk";
import { ENVIRONMENTS, type EnvironmentName, SERVICES } from "../../shared/config.ts";
import { ownerOf } from "../../shared/deployments.ts";
import { LatestTests, Ongoing, RunList } from "./activity.tsx";
import { TITLES, useEnvironment } from "./data.ts";
import { EnvironmentCard, Owner, ServiceCard } from "./live.tsx";
import { ButtonLink, EnvironmentPage, Header, Notice } from "./parts.tsx";

export function Overview() {
  return (
    <>
      <h1>Environments</h1>
      <div className="grid gap-6 lg:grid-cols-2">
        {ENVIRONMENTS.map((environment) => (
          <EnvironmentCard key={environment} environment={environment} />
        ))}
      </div>
      <h2 className="mt-10">Latest deployments</h2>
      <RunList kind="deploy" first={6} empty="Nothing was deployed yet." />
      <h2>Latest test runs</h2>
      <RunList kind="test" first={4} empty="No tests ran yet." />
    </>
  );
}

function Environment({ environment }: { environment: EnvironmentName }) {
  const { running, error, refetch } = useEnvironment(environment);
  const owner = running && ownerOf(running);
  return (
    <EnvironmentPage environment={environment}>
      <Header>
        <h1>{TITLES[environment]}</h1>
        <LatestTests environment={environment} />
      </Header>
      <Problem error={error} retry={refetch} />
      {!running && !error && <Loading />}
      {running && owner && (
        <Notice>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Owner running={running} environment={environment} />
            <ButtonLink to={`/deploy/${environment}`} search={{ takeOver: String(owner.number) }}>
              Return to main
            </ButtonLink>
          </div>
        </Notice>
      )}
      <Ongoing environment={environment} />
      {running && (
        <div className="my-4 grid gap-4 md:grid-cols-3">
          {SERVICES.map((service) => (
            <ServiceCard
              key={service}
              environment={environment}
              service={service}
              release={running[service]}
            />
          ))}
        </div>
      )}
      <h2>Deployments</h2>
      <RunList kind="deploy" environment={environment} first={10} empty="Nothing was deployed yet." />
      <h2>Test runs</h2>
      <RunList kind="test" environment={environment} first={10} empty="No tests ran yet." />
    </EnvironmentPage>
  );
}

export const Staging = () => <Environment environment="staging" />;
export const Production = () => <Environment environment="production" />;
