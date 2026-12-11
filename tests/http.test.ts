import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { postJsonWithRetry } from "../src/core/http.js";

let flakyCalls = 0;
const server = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    if (req.url === "/ok") {
      res.statusCode = JSON.parse(body).hello === "world" ? 200 : 400;
    } else if (req.url === "/flaky") {
      flakyCalls++;
      res.statusCode = flakyCalls < 3 ? 503 : 200;
    } else if (req.url === "/unauthorized") {
      res.statusCode = 401;
    } else {
      res.statusCode = 500;
    }
    res.end();
  });
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(() => server.close());

test("sends JSON and succeeds first time", async () => {
  const r = await postJsonWithRetry(`${base}/ok`, { hello: "world" }, { baseDelayMs: 1 });
  assert.deepEqual(r, { ok: true, status: 200, attempts: 1 });
});

test("retries 5xx until it succeeds", async () => {
  const r = await postJsonWithRetry(`${base}/flaky`, {}, { retries: 3, baseDelayMs: 1 });
  assert.equal(r.ok, true);
  assert.equal(r.attempts, 3);
});

test("does not retry 4xx", async () => {
  const r = await postJsonWithRetry(`${base}/unauthorized`, {}, { retries: 3, baseDelayMs: 1 });
  assert.equal(r.ok, false);
  assert.equal(r.attempts, 1);
  assert.equal(r.status, 401);
});

test("gives up after the retry limit", async () => {
  const r = await postJsonWithRetry(`${base}/broken`, {}, { retries: 2, baseDelayMs: 1 });
  assert.equal(r.ok, false);
  assert.equal(r.attempts, 3);
});
