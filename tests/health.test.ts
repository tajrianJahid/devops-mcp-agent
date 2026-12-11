import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { checkUrlHealth } from "../src/core/health.js";

const server = createServer((req, res) => {
  if (req.url === "/slow") {
    setTimeout(() => res.end("late"), 500);
    return;
  }
  res.statusCode = req.url === "/down" ? 503 : 200;
  res.end("ok");
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(() => server.close());

test("healthy endpoint reports ok and a status", async () => {
  const r = await checkUrlHealth(`${base}/`);
  assert.equal(r.ok, true);
  assert.equal(r.status, 200);
});

test("failing endpoint reports not ok with its status", async () => {
  const r = await checkUrlHealth(`${base}/down`);
  assert.equal(r.ok, false);
  assert.equal(r.status, 503);
});

test("slow endpoint times out", async () => {
  const r = await checkUrlHealth(`${base}/slow`, 100);
  assert.equal(r.ok, false);
  assert.match(r.error ?? "", /timed out/);
});

test("invalid and non-http URLs are rejected", async () => {
  assert.equal((await checkUrlHealth("nope")).ok, false);
  assert.equal((await checkUrlHealth("ftp://example.com")).error, "only http:// and https:// URLs are supported");
});
