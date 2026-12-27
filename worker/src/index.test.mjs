import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./index.js";

const env = { BESTBUY_API_KEY: "testkey" };

async function run(deal, env, handler) {
  const urls = [];
  globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    return new Response(JSON.stringify(handler(String(url))));
  };
  const res = await worker.fetch(new Request(`http://localhost/search?q=sony tv&deal=${deal}`), env, { waitUntil() {} });
  return { urls, body: await res.json() };
}

test("sale", async () => {
  const { urls, body } = await run("sale", env, () => ({ products: [{ sku: "1", name: "TV", salePrice: 100, regularPrice: 200, onSale: true, onlineAvailability: true }] }));
  assert.ok(urls.some(u => u.includes("onSale=true") && u.includes("sort=percentSavings.dsc")));
  assert.equal(body.listings.length, 1);
});

test("refurb", async () => {
  const { urls, body } = await run("refurb", env, () => ({ products: [{ sku: "1", name: "TV", salePrice: 100, regularPrice: 200, onSale: false, onlineAvailability: true }] }));
  assert.ok(urls.some(u => u.includes("condition=refurbished")));
  assert.equal(body.listings[0].condition, "Refurbished");
});

test("openbox", async () => {
  const { urls, body } = await run("openbox", env, (url) => {
    if (url.includes("/beta/products/openBox")) {
      return { results: [{ sku: "1", names: { title: "TV" }, offers: [{ condition: "Open box", prices: { current: 80, regular: 100 } }, { condition: "Open box", prices: { current: 70, regular: 100 } }] }] };
    }
    return { products: [{ sku: "1", name: "TV", salePrice: 100, regularPrice: 200, onSale: false, onlineAvailability: true }] };
  });
  assert.ok(urls.some(u => u.includes("/beta/products/openBox")));
  assert.ok(urls.some(u => u.includes("show=sku")));
  assert.equal(body.listings.length, 2);
  assert.equal(body.listings[0].condition, "Open box");
  assert.equal(body.listings[0].price, 70);
  assert.equal(body.listings[0].wasPrice, 100);
});

test("deal=all without eBay keys", async () => {
  const { urls, body } = await run("all", env, () => ({ products: [{ sku: "1", name: "TV", salePrice: 100, regularPrice: 200, onSale: false, onlineAvailability: true }] }));
  assert.ok(!urls.some(u => u.includes("ebay")));
  assert.equal(body.sources.ebay, undefined);
});

test("sanitize error", async () => {
  globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
  globalThis.fetch = async () => { throw new Error("boom testkey"); };
  const res = await worker.fetch(new Request("http://localhost/search?q=sony tv&deal=all"), env, { waitUntil() {} });
  const body = await res.json();
  assert.ok(body.sources.bestbuy.error.includes("***"));
  assert.ok(!body.sources.bestbuy.error.includes("testkey"));
});
