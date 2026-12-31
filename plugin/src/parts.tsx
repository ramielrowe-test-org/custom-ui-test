import { Link, Tab, Tabs, useRepo } from "@github-custom-ui/sdk";
import type { ReactNode } from "react";
import { type EnvironmentName, isService, type Service } from "../../shared/config.ts";
import type { Source } from "../../shared/deployments.ts";
import { TITLES, useShop } from "./data.ts";

export const SERVICE_TITLES: Record<Service, string> = {
  frontend: "Frontend",
  backend: "Backend",
  worker: "Worker",
};

/** For names from a report, which can have a service that is gone or that this version does not know. */
export const titleOfService = (name: string) => (isService(name) ? SERVICE_TITLES[name] : name);

export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

/** A small label in a frame. */
export const Tag = ({ strong = false, children }: { strong?: boolean; children: ReactNode }) => (
  <span
    className={cx(
      "inline-block max-w-full truncate rounded-full border px-2 align-bottom text-xs leading-5",
      strong ? "border-accent font-semibold text-accent" : "text-muted",
    )}
  >
    {children}
  </span>
);

/** The page of a pull request on GitHub. */
export function PullRequestLink({ number, children }: { number: number; children: ReactNode }) {
  const { data } = useRepo(useShop());
  return data ? <a href={`${data.url}/pull/${number}`}>{children}</a> : children;
}

/** Where a commit comes from. */
export const SourceTag = ({ source }: { source: Source }) =>
  source.type === "main" ? <Tag>main</Tag> : <Tag strong>PR #{source.number}</Tag>;

/** A link that looks like a button. */
export const ButtonLink = ({
  primary = false,
  ...link
}: { primary?: boolean } & Parameters<typeof Link<string>>[0]) => (
  <Link
    {...link}
    className={cx(
      "inline-flex min-h-8.5 items-center rounded-control border px-3 py-1 no-underline",
      primary
        ? "border-transparent bg-primary text-on-primary hover:bg-primary-hover"
        : "bg-background text-foreground hover:bg-raised",
    )}
  />
);

/** How far something is. `value` and `max` count the same things. */
export function Progress({
  label,
  value,
  max,
  failed = false,
}: {
  label: string;
  value: number;
  max: number;
  failed?: boolean;
}) {
  const percent = max > 0 ? Math.round((Math.min(value, max) / max) * 100) : 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-1.5 overflow-hidden rounded-full bg-border"
    >
      <div
        className={cx("h-full rounded-full transition-[width]", failed ? "bg-danger" : "bg-accent")}
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

/** The frame of the pages of an environment. */
export function EnvironmentPage({
  environment,
  children,
}: {
  environment: EnvironmentName;
  children: ReactNode;
}) {
  return (
    <>
      <p className="mb-1 text-muted text-sm">
        <Link to="/">Overview</Link> / {TITLES[environment]}
      </p>
      <Tabs label={TITLES[environment]}>
        <Tab to={`/${environment}`}>What is live</Tab>
        <Tab to={`/deploy/${environment}`}>Deploy</Tab>
        <Tab to={`/test/${environment}`}>Run tests</Tab>
      </Tabs>
      {children}
    </>
  );
}

/** A title with buttons on the other side. */
export const Header = ({ children, actions }: { children: ReactNode; actions?: ReactNode }) => (
  <div className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 [&>h1]:m-0 [&>h2]:m-0">
      {children}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

export const Facts = ({ children }: { children: ReactNode }) => (
  <p className="mb-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-muted">{children}</p>
);

/** Something to know before going on. */
export const Notice = ({ children }: { children: ReactNode }) => (
  <div className="my-4 rounded-box border border-accent bg-raised p-4 [&>p]:m-0">{children}</div>
);

/** Something that a person wrote about a deployment or a test run. */
export const Note = ({ children }: { children: string }) =>
  children ? <p className="my-3 border-s-3 ps-3 wrap-anywhere">{children}</p> : null;
