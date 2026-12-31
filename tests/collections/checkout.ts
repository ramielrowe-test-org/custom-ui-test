import assert from "node:assert/strict";
import { collection } from "../suite.ts";

const CARD = "4242424242424242";
const EMAIL = "sam@example.com";

export default collection("checkout", (test) => {
  test("adds up a cart", { service: "backend", critical: true }, async ({ backend }) => {
    const items = [
      { productId: "mug", quantity: 2 },
      { productId: "candle", quantity: 1 },
    ];
    const { status, json } = await backend.post("/carts", { items });
    assert.equal(status, 201);
    assert.equal(json.subtotal, 3700);
  });

  test("charges shipping for small orders", { service: "backend", critical: true }, async ({ backend }) => {
    const { json } = await backend.post("/carts", { items: [{ productId: "mug", quantity: 1 }] });
    assert.equal(json.shipping, 495);
    assert.equal(json.total, 1895);
  });

  test("ships for free from 50 euros", { service: "backend", critical: true }, async ({ backend }) => {
    const { json } = await backend.post("/carts", { items: [{ productId: "pan", quantity: 1 }] });
    assert.equal(json.shipping, 0);
    assert.equal(json.total, 5200);
  });

  test("promises the same free shipping on the page", { service: "frontend" }, async ({ frontend }) => {
    assert.match((await frontend.get("/")).text, /Free shipping from €50\.00/);
  });

  test("refuses an empty cart", { service: "backend" }, async ({ backend }) => {
    assert.equal((await backend.post("/carts", { items: [] })).status, 400);
  });

  test("refuses more than there is in stock", { service: "backend" }, async ({ backend }) => {
    const { status, json } = await backend.post("/carts", { items: [{ productId: "blanket", quantity: 99 }] });
    assert.equal(status, 409);
    assert.match(json.error, /Wool blanket left/);
  });

  test("takes a payment", { service: "backend", critical: true }, async ({ backend, step }) => {
    const cart = await step("Fill a cart", async () => {
      const { json } = await backend.post("/carts", { items: [{ productId: "notebook", quantity: 1 }] });
      return json;
    });
    await step("Pay with a good card", async () => {
      const { status, json } = await backend.post("/orders", { cartId: cart.id, email: EMAIL, card: CARD });
      assert.equal(status, 201);
      assert.equal(json.total, cart.total);
      assert.equal(json.card, "**** 4242");
    });
    await step("Find the cart empty afterwards", async () => {
      assert.equal((await backend.get(`/carts/${cart.id}`)).status, 404);
    });
  });

  test("says when a card is declined", { service: "backend", critical: true }, async ({ backend, step }) => {
    const { json: cart } = await backend.post("/carts", { items: [{ productId: "pen", quantity: 1 }] });
    await step("Pay with a bad card", async () => {
      const order = { cartId: cart.id, email: EMAIL, card: "4000000000000002" };
      const { status, json } = await backend.post("/orders", order);
      assert.equal(status, 402);
      assert.equal(json.error, "The card was declined");
    });
    await step("Find the cart as it was", async () => {
      assert.equal((await backend.get(`/carts/${cart.id}`)).status, 200);
    });
  });

  test("refuses an order without an email address", { service: "backend" }, async ({ backend }) => {
    const { json: cart } = await backend.post("/carts", { items: [{ productId: "pen", quantity: 1 }] });
    assert.equal((await backend.post("/orders", { cartId: cart.id, email: "sam", card: CARD })).status, 400);
  });
});
