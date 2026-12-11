import { test } from "node:test";
import assert from "node:assert/strict";
import { requiresApproval, parseList } from "../src/core/approval.js";

const none = new Set<string>();

test("read-only tools run without approval", () => {
  assert.equal(requiresApproval({ name: "check_url_health", annotations: { readOnlyHint: true } }, none), false);
});

test("destructive tools need approval, even if also marked read-only", () => {
  assert.equal(requiresApproval({ name: "send_webhook", annotations: { destructiveHint: true } }, none), true);
  assert.equal(
    requiresApproval({ name: "odd", annotations: { readOnlyHint: true, destructiveHint: true } }, none),
    true,
  );
});

test("tools without annotations, unknown tools and listed tools need approval", () => {
  assert.equal(requiresApproval({ name: "mystery" }, none), true);
  assert.equal(requiresApproval(undefined, none), true);
  assert.equal(
    requiresApproval({ name: "list_s3_buckets", annotations: { readOnlyHint: true } }, new Set(["list_s3_buckets"])),
    true,
  );
});

test("parseList trims and drops empties", () => {
  assert.deepEqual(parseList(" a, b ,,c "), ["a", "b", "c"]);
  assert.deepEqual(parseList(undefined), []);
});
