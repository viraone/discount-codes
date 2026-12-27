import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

export function createCache({ max = 200, now = () => Date.now() } = {}) {
  const entries = new Map();

  async function match(request) {
    const key = request.url;
    const entry = entries.get(key);
    if (!entry) return undefined;
    if (now() >= entry.expiresAt) {
      entries.delete(key);
      return undefined;
    }
    const body = await entry.response.clone().text();
    return new Response(body, {
      status: entry.response.status,
      statusText: entry.response.statusText,
      headers: entry.response.headers,
    });
  }

  async function put(request, response) {
    const key = request.url;
    const body = await response.clone().text();
    const stored = new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
    const cc = response.headers.get("Cache-Control") || "";
    const match = cc.match(/max-age=(\d+)/);
    const maxAge = match ? Number(match[1]) : 900;
    const expiresAt = now() + maxAge * 1000;
    entries.delete(key);
    entries.set(key, { response: stored, expiresAt });
    while (entries.size > max) {
      const oldest = entries.keys().next().value;
      entries.delete(oldest);
    }
  }

  return { match, put };
}

export function createHandler({ worker, env, now = () => Date.now(), maxPerSecond = 4 }) {
  const timestamps = [];

  return async (request) => {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/search") {
      const t = now();
      while (timestamps.length && t - timestamps[0] >= 1000) {
        timestamps.shift();
      }
      if (timestamps.length >= maxPerSecond) {
        return new Response(JSON.stringify({ error: "Busy, try again in a second" }), {
          status: 429,
          headers: { "Content-Type": "application/json" },
        });
      }
      timestamps.push(t);
    }
    try {
      return await worker.fetch(request, env, {
        waitUntil: (p) => {
          p.catch(() => {});
        },
      });
    } catch {
      console.log("search failed");
      return new Response(JSON.stringify({ error: "Server error" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  globalThis.caches = { default: createCache() };
  const worker = (await import("./src/index.js")).default;
  const env = process.env;
  const handler = createHandler({ worker, env });
  const server = createServer(async (req, res) => {
    const headers = {};
    if (req.headers.origin) {
      headers.origin = req.headers.origin;
    }
    const request = new Request("http://localhost" + req.url, {
      method: req.method,
      headers,
    });
    const response = await handler(request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    const body = await response.text();
    res.end(body);
  });
  const port = Number(process.env.PORT) || 3001;
  server.listen(port, "127.0.0.1");
}

