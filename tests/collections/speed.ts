import assert from "node:assert/strict";
import { type Client, collection, type Tools } from "../suite.ts";

/** How long the slowest of twenty requests takes, apart from one that may be bad luck. */
async function slowest(client: Client, path: string): Promise<number> {
  const times: number[] = [];
  for (let round = 0; round < 5; round++) {
    const answers = await Promise.all(Array.from({ length: 4 }, () => client.get(path)));
    times.push(...answers.map(({ milliseconds }) => milliseconds));
  }
  return times.sort((a, b) => a - b).at(-2) ?? 0;
}

async function check({ options }: Tools, client: Client, path: string) {
  const time = await slowest(client, path);
  assert.ok(time <= options.timeLimit, `${path} took ${time} ms, and the limit is ${options.timeLimit} ms`);
}

export default collection("speed", (test) => {
  test("the start page is fast", { service: "frontend", critical: true }, (tools) => check(tools, tools.frontend, "/"));
  test("a product page is fast", { service: "frontend" }, (tools) => check(tools, tools.frontend, "/products/lamp"));
  test("the list of products is fast", { service: "backend", critical: true }, (tools) =>
    check(tools, tools.backend, "/products"),
  );
  test("a search is fast", { service: "backend" }, (tools) => check(tools, tools.backend, "/products?search=a&sort=price"));
});
