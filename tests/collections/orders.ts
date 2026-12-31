import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { type Client, collection, type Tools } from "../suite.ts";

async function order(backend: Client, productId = "candle") {
  const { json: cart } = await backend.post("/carts", { items: [{ productId, quantity: 1 }] });
  const { status, json } = await backend.post("/orders", {
    cartId: cart.id,
    email: "sam@example.com",
    card: "4242424242424242",
  });
  assert.equal(status, 201);
  return json as { id: string };
}

/** The worker needs a moment. */
async function waitFor({ backend }: Tools, id: string, what: string, isDone: (order: { status: string; emails: string[] }) => boolean) {
  for (const end = Date.now() + 5000; ; await sleep(150)) {
    const { json } = await backend.get(`/orders/${id}`);
    if (isDone(json)) return json;
    if (Date.now() > end) assert.fail(`${what} within 5 seconds. The order is "${json.status}" with ${json.emails.length} emails`);
  }
}

export default collection("orders", (test) => {
  test("ships an order", { service: "worker", critical: true }, async (tools) => {
    const { id } = await tools.step("Place an order", () => order(tools.backend));
    await tools.step("Wait until it is shipped", () =>
      waitFor(tools, id, "The order was not shipped", ({ status }) => status === "shipped"),
    );
  });

  test("confirms an order by email", { service: "worker", critical: true }, async (tools) => {
    const { id } = await tools.step("Place an order", () => order(tools.backend));
    const { emails } = await tools.step("Wait for the email", () =>
      waitFor(tools, id, "No email was sent", ({ emails }) => emails.length > 0),
    );
    assert.equal(emails[0], "Thank you for your order");
  });

  test("tells the customer when it ships", { service: "worker" }, async (tools) => {
    const { id } = await order(tools.backend);
    const { emails } = await waitFor(tools, id, "No second email was sent", ({ emails }) => emails.length > 1);
    assert.equal(emails[1], "Your order is on its way");
  });

  test("keeps up with several orders", { service: "worker" }, async (tools) => {
    const orders = await tools.step("Place five orders", () =>
      Promise.all(Array.from({ length: 5 }, () => order(tools.backend))),
    );
    await tools.step("Wait until all are shipped", () =>
      Promise.all(
        orders.map(({ id }) => waitFor(tools, id, "An order was not shipped", ({ status }) => status === "shipped")),
      ),
    );
  });

  test("takes what was bought out of the stock", { service: "backend" }, async ({ backend }) => {
    const { json: before } = await backend.get("/products/kettle");
    await order(backend, "kettle");
    const { json: after } = await backend.get("/products/kettle");
    assert.equal(after.stock, before.stock - 1);
  });

  test("hides the card number", { service: "backend", critical: true }, async ({ backend }) => {
    const { id } = await order(backend);
    assert.doesNotMatch((await backend.get(`/orders/${id}`)).text, /4242424242424242/);
  });
});
