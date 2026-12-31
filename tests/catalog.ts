// Writes the list of tests for the plugin, which cannot load the tests themselves: `npm run catalog`.

import { writeFileSync } from "node:fs";
import { COLLECTIONS } from "../shared/config.ts";
import { collections } from "./run.ts";

export const catalog = COLLECTIONS.flatMap(({ id }) =>
  collections[id].tests.map(({ title, service, critical }) => ({ collection: id, title, service, critical })),
);

if (import.meta.main) {
  writeFileSync(new URL("../shared/catalog.json", import.meta.url), `${JSON.stringify(catalog, null, 2)}\n`);
}
