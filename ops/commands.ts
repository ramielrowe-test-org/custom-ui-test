// The commands that people write in comments on pull requests.

import { ENVIRONMENTS, type EnvironmentName, isEnvironment, type Service } from "../shared/config.ts";
import { readServices } from "../shared/deployments.ts";

export interface Command {
  action: "deploy" | "return";
  environment: EnvironmentName;
  services: Service[];
  takeOver: boolean;
}

export const HELP = `These commands work here:

| Command | What it does |
| --- | --- |
| \`/deploy staging\` | Deploys all services from this pull request |
| \`/deploy staging frontend,backend\` | Deploys only these services |
| \`/return staging\` | Deploys the latest \`main\` to staging |

Add \`--take-over\` when another pull request has staging.`;

/** Reads the first line of a comment. Gives null when it is no command, and throws when it is a wrong one. */
export function readCommand(comment: string): Command | null {
  const [line = ""] = comment.trimStart().split(/\r?\n/);
  const [first, environment, ...rest] = line.trim().split(/\s+/);
  if (first !== "/deploy" && first !== "/return") return null;
  const action = first === "/deploy" ? "deploy" : "return";
  if (!isEnvironment(environment)) throw new Error(`Name an environment: ${ENVIRONMENTS.join(" or ")}`);
  const takeOver = rest.includes("--take-over");
  const services = rest.filter((word) => word !== "--take-over");
  const option = services.find((word) => word.startsWith("-"));
  if (option) throw new Error(`"${option}" is no option`);
  return { action, environment, services: readServices(services.join(",")), takeOver };
}
