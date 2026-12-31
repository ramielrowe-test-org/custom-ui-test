// The pages of the shop. It gets everything from the backend.
import { createServer } from "node:http";
import about from "./package.json" with { type: "json" };

const PORT = Number(process.env.PORT ?? 4000);
const BACKEND_URL = process.env.BACKEND_URL ?? "http://127.0.0.1:4100";

const escape = (text) => String(text).replace(/[&<>"]/g, (each) => `&#${each.charCodeAt(0)};`);
const euros = (cents) => `€${(cents / 100).toFixed(2)}`;

const layout = (title, content) => `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>${escape(title)} · Shop</title></head>
<body>
<header><a href="/">Shop</a> <nav><a href="/?category=kitchen">Kitchen</a> <a href="/?category=home">Home</a> <a href="/?category=office">Office</a></nav></header>
<main><h1>${escape(title)}</h1>${content}</main>
<footer>Free shipping from €30.00</footer>
</body>
</html>`;

async function load(path) {
  const response = await fetch(BACKEND_URL + path);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`The backend answered ${response.status}`);
  return response.json();
}

async function home(query) {
  const { items } = await load(`/products?${query}`);
  const cards = items.map(
    ({ id, name, price, stock }) =>
      `<li><a href="/products/${id}">${escape(name)}</a> <span class="price">${euros(price)}</span>${stock ? "" : " <em>Sold out</em>"}</li>`,
  );
  const list = cards.length ? `<ul class="products">${cards.join("")}</ul>` : "<p>Nothing found.</p>";
  return [200, layout("Everything for your home", list)];
}

async function product(id) {
  const found = await load(`/products/${encodeURIComponent(id)}`);
  if (!found) return [404, layout("Page not found", "<p>Please check the address.</p>")];
  const button = found.stock ? "<button>Add to cart</button>" : "<button disabled>Sold out</button>";
  return [200, layout(found.name, `<p class="price">${euros(found.price)}</p>${button}`)];
}

createServer(async (request, response) => {
  const url = new URL(request.url, "http://frontend");
  if (url.pathname === "/health") {
    const body = { status: "ok", service: "frontend", version: about.version };
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    return;
  }
  let status, html;
  try {
    const [, first, id] = url.pathname.split("/");
    if (url.pathname === "/") [status, html] = await home(url.searchParams);
    else if (first === "products" && id) [status, html] = await product(id);
    else [status, html] = [404, layout("Page not found", "<p>Please check the address.</p>")];
  } catch {
    [status, html] = [502, layout("Something went wrong", "<p>Please try again in a moment.</p>")];
  }
  response.writeHead(status, { "content-type": "text/html; charset=utf-8" }).end(html);
}).listen(PORT, "127.0.0.1");
