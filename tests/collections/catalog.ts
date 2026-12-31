import assert from "node:assert/strict";
import { collection } from "../suite.ts";

interface Product {
  id: string;
  category: string;
  price: number;
}

export default collection("catalog", (test) => {
  test("lists all products", { service: "backend", critical: true }, async ({ backend }) => {
    const { json } = await backend.get("/products");
    assert.equal(json.total, 10);
    assert.equal(json.items.length, 10);
  });

  test("filters by category", { service: "backend" }, async ({ backend }) => {
    const { json } = await backend.get("/products?category=kitchen");
    assert.equal(json.total, 3);
    assert.ok(json.items.every(({ category }: Product) => category === "kitchen"));
  });

  test("searches without regard to case", { service: "backend" }, async ({ backend }) => {
    const { json } = await backend.get("/products?search=LAMP");
    assert.deepEqual(
      json.items.map(({ id }: Product) => id),
      ["lamp"],
    );
  });

  test("sorts by price", { service: "backend" }, async ({ backend }) => {
    const { json } = await backend.get("/products?sort=price");
    const prices = json.items.map(({ price }: Product) => price);
    assert.deepEqual(
      prices,
      prices.toSorted((a: number, b: number) => a - b),
    );
  });

  test("limits how many products come at once", { service: "backend" }, async ({ backend, step }) => {
    await step("Ask for two", async () => {
      const { json } = await backend.get("/products?limit=2");
      assert.equal(json.items.length, 2);
      assert.equal(json.total, 10);
    });
    await step("Refuse a limit that makes no sense", async () => {
      assert.equal((await backend.get("/products?limit=0")).status, 400);
    });
  });

  test("shows a product with its price", { service: "frontend", critical: true }, async ({ frontend, backend, step }) => {
    const product = await step("Read the product from the API", async () => (await backend.get("/products/mug")).json);
    await step("Compare it with its page", async () => {
      const page = await frontend.get("/products/mug");
      assert.equal(page.status, 200);
      assert.ok(page.text.includes(product.name), "The page does not have the name");
      assert.match(page.text, /€14\.00/);
      assert.match(page.text, /Add to cart/);
    });
  });

  test("marks products that are sold out", { service: "frontend" }, async ({ frontend }) => {
    const page = await frontend.get("/products/poster");
    assert.match(page.text, /<button disabled>Sold out<\/button>/);
  });

  test("says when a product does not exist", { service: "frontend" }, async ({ frontend }) => {
    assert.equal((await frontend.get("/products/unicorn")).status, 404);
  });

  test("says when a search finds nothing", { service: "frontend" }, async ({ frontend }) => {
    const page = await frontend.get("/?search=unicorn");
    assert.equal(page.status, 200);
    assert.match(page.text, /Nothing found/);
  });
});
