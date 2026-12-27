import { test } from "node:test";
import assert from "node:assert/strict";
import { createCache, createHandler } from "./server.mjs";

test("cache returns a fresh readable Response twice and expires using an injected now", async () => {
  let nowValue = 1000;
  const cache = createCache({ now: () => nowValue });
  const request = new Request("http://localhost/search?q=foo");
  const response = new Response("hello", {
    status: 201,
    headers: { "Cache-Control": "max-age=10" },
  });
  await cache.put(request, response);

  const first = await cache.match(request);
  assert.ok(first);
  assert.equal(first.status, 201);
  assert.equal(await first.text(), "hello");

  const second = await cache.match(request);
  assert.ok(second);
  assert.equal(second.status, 201);
  assert.equal(await second.text(), "hello");

  nowValue += 10000;
  const third = await cache.match(request);
  assert.equal(third, undefined);
});

test("cache drops the oldest past max", async () => {
  const cache = createCache({ max: 2 });
  const r1 = new Request("http://localhost/1");
  const r2 = new Request("http://localhost/2");
  const r3 = new Request("http://localhost/3");
  await cache.put(r1, new Response("a"));
  await cache.put(r2, new Response("b"));
  await cache.put(r3, new Response("c"));

  assert.equal(await cache.match(r1), undefined);
  assert.ok(await cache.match(r2));
  assert.ok(await cache.match(r3));
});

test("handler returns 429 on the 5th /search within a second and allows again after now advances 1000 ms", async () => {
  let nowValue = 0;
  const worker = {
    fetch: async () => new Response("ok"),
  };
  const handler = createHandler({ worker, env: {}, now: () => nowValue, maxPerSecond: 4 });

  for (let i = 0; i < 4; i++) {
    const res = await handler(new Request("http://localhost/search?q=foo"));
    assert.equal(res.status, 200);
  }
  const res5 = await handler(new Request("http://localhost/search?q=foo"));
  assert.equal(res5.status, 429);
  assert.deepEqual(await res5.json(), { error: "Busy, try again in a second" });

  nowValue += 1000;
  const res6 = await handler(new Request("http://localhost/search?q=foo"));
  assert.equal(res6.status, 200);
});

test("handler returns 500 when worker.fetch throws", async () => {
  const worker = {
    fetch: async () => {
      throw new Error("boom");
    },
  };
  const handler = createHandler({ worker, env: {} });
  const res = await handler(new Request("http://localhost/search?q=foo"));
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: "Server error" });
});

