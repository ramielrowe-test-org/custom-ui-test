// The last job of the workflow `test-suite`. It puts the results of all collections into one report.

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { list, object } from "../shared/checks.ts";
import { COLLECTIONS } from "../shared/config.ts";
import { count, missingFrom, readCollection, readDetails, readReport } from "../shared/report.ts";
import { env, plain } from "./github.ts";

const results = existsSync("out/results")
  ? readdirSync("out/results", { recursive: true, encoding: "utf8" })
      .filter((name) => name.endsWith(".json"))
      .map((name) => object(JSON.parse(readFileSync(join("out/results", name), "utf8"))))
  : [];
const plan = object(JSON.parse(readFileSync("out/plan.json", "utf8")));
const order: string[] = COLLECTIONS.map(({ id }) => id);
const report = readReport({
  ...plan,
  finishedAt: new Date().toISOString(),
  collections: results
    .map(({ summary }) => readCollection(summary))
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)),
});

mkdirSync("out/report/details", { recursive: true });
writeFileSync("out/report/summary.json", JSON.stringify(report));
for (const details of results.flatMap(({ details }) => list(details, readDetails))) {
  if (!/^[a-z]+-\d+$/.test(details.id)) throw new Error("This is no ID of a test");
  writeFileSync(`out/report/details/${details.id}.json`, JSON.stringify(details));
}

const { all, failed, flaky } = count(report.collections);
const missing = missingFrom(report);
const rows = report.collections.flatMap(({ tests }) =>
  tests
    .filter(({ status }) => status === "failed" || status === "flaky")
    .map(({ title, status, error }) => `| ${status} | ${plain(title)} | ${plain(error ?? "")} |`),
);
const table = rows.length ? `\n\n| | Test | Why |\n| --- | --- | --- |\n${rows.join("\n")}` : "";
appendFileSync(
  env("GITHUB_STEP_SUMMARY"),
  `## ${report.environment}: ${all - failed} of ${all} tests passed${flaky ? `, ${flaky} of them only on another try` : ""}${missing.length ? `. No results from: ${missing.join(", ")}` : ""}${table}\n`,
);
