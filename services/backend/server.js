// The API of the shop. It keeps everything in memory, and each test run starts a new copy.
import { createServer } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import about from "./package.json" with { type: "json" };
import { products as catalog } from "./products.js";

const PORT = Number(process.env.PORT ?? 4100);
const LATENCY = Number(process.env.LATENCY ?? 0);
const FREE_SHIPPING_FROM = 5000;
const SHIPPING = 495;
const DECLINED_CARD = "4000000000000002";

const products = new Map(catalog.map((product) => [product.id, { ...product }]));
const carts = new Map();
const orders = new Map();
const jobs = [];
let lastId = 0;
const newId = (kind) => `${kind}_${++lastId}`;

class Refused extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function listProducts(query) {
  const [category, search] = [query.get("category"), query.get("search")?.toLowerCase()];
  const limit = Number(query.get("limit") ?? 20);
  if (!Number.isInteger(limit) || limit < 1) throw new Refused(400, "limit has to be a positive number");
  const found = [...products.values()].filter(
    (product) =>
      (!category || product.category === category) &&
      (!search || product.name.toLowerCase().includes(search)),
  );
  if (query.get("sort") === "price") found.sort((a, b) => a.price - b.price);
  return { total: found.length, items: found.slice(0, limit) };
}

function findProduct(id) {
  const product = products.get(id);
  if (!product) throw new Refused(404, "There is no such product");
  return product;
}

const DISCOUNTS = { WELCOME10: 0.1, SUMMER20: 0.2 };

function addCart({ items, code }) {
  if (!Array.isArray(items) || items.length === 0) throw new Refused(400, "The cart is empty");
  const lines = items.map(({ productId, quantity }) => {
    const product = findProduct(productId);
    if (!Number.isInteger(quantity) || quantity < 1) throw new Refused(400, "quantity has to be 1 or more");
    if (quantity > product.stock) throw new Refused(409, `Only ${product.stock} of ${product.name} left`);
    return { productId, quantity, price: product.price, total: product.price * quantity };
  });
  const subtotal = lines.reduce((sum, line) => sum + line.total, 0);
  const discount = Math.round(subtotal * DISCOUNTS[code]);
  const shipping = subtotal - discount >= FREE_SHIPPING_FROM ? 0 : SHIPPING;
  const cart = { id: newId("cart"), lines, subtotal, discount, shipping, total: subtotal - discount + shipping };
  carts.set(cart.id, cart);
  return cart;
}

function findCart(id) {
  const cart = carts.get(id);
  if (!cart) throw new Refused(404, "There is no such cart");
  return cart;
}

function addOrder({ cartId, email, card }) {
  const cart = findCart(cartId);
  if (!/^\S+@\S+\.\S+$/.test(email ?? "")) throw new Refused(400, "This is not an email address");
  if (!/^\d{16}$/.test(card ?? "")) throw new Refused(400, "This is not a card number");
  if (card === DECLINED_CARD) throw new Refused(402, "The card was declined");
  for (const { productId, quantity } of cart.lines) {
    if (findProduct(productId).stock < quantity) throw new Refused(409, "Someone else was faster");
  }
  for (const { productId, quantity } of cart.lines) findProduct(productId).stock -= quantity;
  carts.delete(cartId);
  const order = { id: newId("order"), status: "paid", email, card: `**** ${card.slice(-4)}`, total: cart.total, emails: [] };
  orders.set(order.id, order);
  jobs.push({ id: newId("job"), type: "confirm", orderId: order.id }, { id: newId("job"), type: "ship", orderId: order.id });
  return order;
}

function findOrder(id) {
  const order = orders.get(id);
  if (!order) throw new Refused(404, "There is no such order");
  return order;
}

/** The worker says here what it did for an order. */
function updateOrder(id, { status, email }) {
  const order = findOrder(id);
  if (status) order.status = status;
  if (email) order.emails.push(email);
  return order;
}

async function answer(method, url, body) {
  const [, first, id] = url.pathname.split("/");
  switch (`${method} /${first}${id ? "/:id" : ""}`) {
    case "GET /health":
      return [200, { status: "ok", service: "backend", version: about.version }];
    case "GET /products":
      return [200, listProducts(url.searchParams)];
    case "GET /products/:id":
      return [200, findProduct(id)];
    case "POST /carts":
      return [201, addCart(body)];
    case "GET /carts/:id":
      return [200, findCart(id)];
    case "POST /orders":
      return [201, addOrder(body)];
    case "GET /orders/:id":
      return [200, findOrder(id)];
    case "PATCH /orders/:id":
      return [200, updateOrder(id, body)];
    case "GET /jobs":
      return [200, { waiting: jobs.length }];
    case "POST /jobs":
      return [200, { job: jobs.shift() ?? null }];
    default:
      return [404, { error: "Not found" }];
  }
}

async function readBody(request) {
  const parts = [];
  for await (const part of request) parts.push(part);
  if (parts.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(parts).toString()) ?? {};
  } catch {
    throw new Refused(400, "The body is not valid JSON");
  }
}

createServer(async (request, response) => {
  let status, body;
  try {
    const sent = await readBody(request);
    await sleep(LATENCY * (0.5 + Math.random()));
    [status, body] = await answer(request.method, new URL(request.url, "http://backend"), sent);
  } catch (error) {
    [status, body] = [error.status ?? 500, { error: error.message }];
  }
  response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
}).listen(PORT, "127.0.0.1");
