import { test } from "node:test";
import assert from "node:assert/strict";
import {
  renderTemplate,
  templateVariables,
  matchesFilter,
  isHostAllowed,
  planWebhook,
} from "../src/core/webhookTemplate.js";

test("renderTemplate fills and URL-encodes placeholders", () => {
  const { url, missing } = renderTemplate("https://h.example.com/{{entityType}}/{{entityId}}?e={{eventType}}", {
    entityType: "asset",
    entityId: "a b/1",
    eventType: "asset.created",
  });
  assert.equal(url, "https://h.example.com/asset/a%20b%2F1?e=asset.created");
  assert.deepEqual(missing, []);
});

test("renderTemplate reports missing values", () => {
  const { missing } = renderTemplate("https://h.example.com/{{ entityId }}/{{team}}", { entityId: "42" });
  assert.deepEqual(missing, ["team"]);
});

test("templateVariables lists unique names in order", () => {
  assert.deepEqual(templateVariables("{{a}}/{{b}}/{{a}}"), ["a", "b"]);
});

test("matchesFilter: empty filter matches everything", () => {
  assert.equal(matchesFilter(undefined, { entityId: "1", eventType: "x" }).matched, true);
  assert.equal(matchesFilter({ entityIds: [], eventTypes: [] }, { entityId: "1", eventType: "x" }).matched, true);
});

test("matchesFilter: entity and event type filters", () => {
  const filter = { entityIds: ["42"], eventTypes: ["asset.updated"] };
  assert.equal(matchesFilter(filter, { entityId: "42", eventType: "asset.updated" }).matched, true);
  assert.equal(matchesFilter(filter, { entityId: "7", eventType: "asset.updated" }).matched, false);
  assert.equal(matchesFilter(filter, { entityId: "42", eventType: "asset.deleted" }).matched, false);
});

test("isHostAllowed: https only, allowlist with subdomains, empty list denies", () => {
  assert.equal(isHostAllowed("https://webhook.site/abc", ["webhook.site"]).matched, true);
  assert.equal(isHostAllowed("https://hooks.example.com/x", ["example.com"]).matched, true);
  assert.equal(isHostAllowed("https://evil-example.com/x", ["example.com"]).matched, false);
  assert.equal(isHostAllowed("http://webhook.site/abc", ["webhook.site"]).matched, false);
  assert.equal(isHostAllowed("https://webhook.site/abc", []).matched, false);
  assert.equal(isHostAllowed("not a url", ["webhook.site"]).matched, false);
});

test("planWebhook only sends when filter, values and host all pass", () => {
  const template = "https://webhook.site/{{token}}?entity={{entityId}}";
  const ok = planWebhook(
    template,
    { entityId: "42", eventType: "asset.updated", extraVars: { token: "abc" } },
    { entityIds: ["42"] },
    ["webhook.site"],
  );
  assert.equal(ok.willSend, true);
  assert.equal(ok.url, "https://webhook.site/abc?entity=42");

  const wrongEntity = planWebhook(
    template,
    { entityId: "7", eventType: "asset.updated", extraVars: { token: "abc" } },
    { entityIds: ["42"] },
    ["webhook.site"],
  );
  assert.equal(wrongEntity.willSend, false);

  const missingToken = planWebhook(template, { entityId: "42", eventType: "asset.updated" }, undefined, ["webhook.site"]);
  assert.equal(missingToken.willSend, false);
  assert.deepEqual(missingToken.missing, ["token"]);
});
