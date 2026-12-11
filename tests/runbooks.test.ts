import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chunkMarkdown, loadRunbooks, searchRunbooks, tokenize } from "../src/core/runbooks.js";

const runbookDir = fileURLToPath(new URL("../runbooks", import.meta.url));

test("tokenize lowercases and drops stopwords", () => {
  assert.deepEqual(tokenize("How do I fix a CrashLoopBackOff?"), ["fix", "crashloopbackoff"]);
});

test("chunkMarkdown splits by heading", () => {
  const chunks = chunkMarkdown("doc.md", "# Title\nintro\n## Step one\ndo this\n## Step two\ndo that");
  assert.deepEqual(
    chunks.map((c) => c.heading),
    ["Title", "Step one", "Step two"],
  );
  assert.equal(chunks[1].text, "do this");
});

test("search finds the Kubernetes runbook for a CrashLoopBackOff question", () => {
  const chunks = loadRunbooks(runbookDir);
  assert.ok(chunks.length > 0, "sample runbooks should load");
  const hits = searchRunbooks(chunks, "pod stuck in CrashLoopBackOff", 3);
  assert.ok(hits.length > 0);
  assert.equal(hits[0].source, "kubernetes-crashloopbackoff.md");
});

test("search finds the webhook runbook for delivery failures", () => {
  const hits = searchRunbooks(loadRunbooks(runbookDir), "webhook deliveries failing with 401", 3);
  assert.equal(hits[0].source, "webhook-delivery-failures.md");
});

test("search returns nothing for an empty query or missing folder", () => {
  assert.deepEqual(searchRunbooks(loadRunbooks(runbookDir), "the and of"), []);
  assert.deepEqual(loadRunbooks("/no/such/folder"), []);
});
