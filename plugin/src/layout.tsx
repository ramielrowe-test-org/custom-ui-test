import { Button, Link, Slot, useAppTitle, useSession } from "@github-custom-ui/sdk";
import { type ReactNode, useState } from "react";
import { ENVIRONMENTS } from "../../shared/config.ts";
import { TITLES, useShop } from "./data.ts";

const NAVIGATION =
  "rounded-control px-3 py-1.5 text-inherit no-underline hover:bg-raised aria-[current=page]:bg-raised aria-[current=page]:font-semibold";

/** The frame around every page. It leads to the environments first, and to the standard pages of the repo. */
export function Layout({ children }: { children: ReactNode }) {
  const { person, signOut } = useSession();
  const { owner, name } = useShop();
  const [failed, setFailed] = useState(false);
  return (
    <>
      <header className="border-b">
        <div className="mx-auto flex max-w-page flex-wrap items-center gap-x-4 gap-y-2 px-6 py-3">
          <Link
            to="/"
            className="flex items-center gap-2 font-bold me-auto text-inherit text-lg no-underline md:me-0"
          >
            <span aria-hidden="true" className="size-5 rounded-control bg-primary" />
            {useAppTitle()}
          </Link>
          <nav
            aria-label="Main"
            className="-mx-3 order-last flex w-full flex-wrap gap-1 md:order-none md:mx-0 md:w-auto md:flex-1"
          >
            {ENVIRONMENTS.map((environment) => (
              <Link key={environment} to={`/${environment}`} className={NAVIGATION}>
                {TITLES[environment]}
              </Link>
            ))}
            <Link to="/repos/$owner/$name/runs" params={{ owner, name }} className={NAVIGATION}>
              All workflows
            </Link>
          </nav>
          <Slot name="header.end" props={{}} />
          <img src={person.avatarUrl} alt="" width="24" height="24" className="rounded-full" />
          <span>{person.login}</span>
          <Button onClick={() => signOut().catch(() => setFailed(true))}>Sign out</Button>
          {failed && (
            <span role="alert" className="text-danger">
              Signing out failed.
            </span>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-page p-6">{children}</main>
    </>
  );
}
