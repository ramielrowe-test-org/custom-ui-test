import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { collection } from "../suite.ts";

export default collection("smoke", (test) => {
  for (const service of ["frontend", "backend", "worker"] as const) {
    test(`the ${service} is healthy`, { service, critical: true }, async (tools) => {
      const health = await tools[service].get("/health");
      assert.equal(health.status, 200);
      assert.equal(health.json.status, "ok");
      assert.equal(health.json.service, service);
    });
  }

  test("the start page shows products", { service: "frontend", critical: true }, async ({ frontend }) => {
    const page = await frontend.get("/");
    assert.equal(page.status, 200);
    assert.match(page.text, /<ul class="products">/);
  });

  test("the worker reaches the backend", { service: "worker", critical: true }, async ({ worker }) => {
    // It asks for work ten times a second, also when it started before the backend.
    await sleep(500);
    const health = await worker.get("/health");
    assert.equal(health.json.lastError, null);
  });

  test("an unknown address gives a friendly page", { service: "frontend" }, async ({ frontend }) => {
    const page = await frontend.get("/nowhere");
    assert.equal(page.status, 404);
    assert.match(page.text, /Page not found/);
  });

  test("an unknown address of the API gives JSON", { service: "backend" }, async ({ backend }) => {
    const answer = await backend.get("/nowhere");
    assert.equal(answer.status, 404);
    assert.deepEqual(answer.json, { error: "Not found" });
  });
});
