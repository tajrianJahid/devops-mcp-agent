#!/usr/bin/env node
/**
 * DevOps MCP server.
 *
 * Exposes DevOps tools over the Model Context Protocol (stdio transport), so any
 * MCP client can use them: this repo's Claude agent, Claude Desktop, or the MCP Inspector.
 *
 * Important: with the stdio transport, stdout carries protocol messages.
 * Log only to stderr (console.error), never console.log.
 */
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";
import { EC2Client, DescribeInstancesCommand, type Instance } from "@aws-sdk/client-ec2";
import { S3Client, ListBucketsCommand } from "@aws-sdk/client-s3";

import { checkUrlHealth } from "../core/health.js";
import { loadRunbooks, searchRunbooks } from "../core/runbooks.js";
import { planWebhook } from "../core/webhookTemplate.js";
import { postJsonWithRetry } from "../core/http.js";
import { parseList } from "../core/approval.js";

const RUNBOOK_DIR = process.env.RUNBOOK_DIR ?? fileURLToPath(new URL("../../runbooks", import.meta.url));
const ALLOWED_HOSTS = parseList(process.env.WEBHOOK_ALLOWED_HOSTS);
const DEFAULT_REGION = process.env.AWS_REGION ?? "us-east-1";

const runbooks = loadRunbooks(RUNBOOK_DIR);

// ---------- helpers ----------

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

const ok = (data: unknown): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
});

const fail = (message: string, details?: unknown): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify({ error: message, details }, null, 2) }],
  isError: true,
});

const errorMessage = (err: unknown) => (err instanceof Error ? `${err.name}: ${err.message}` : String(err));

const webhookInput = {
  template: z
    .string()
    .min(1)
    .describe("Webhook URL template, e.g. https://webhook.site/{{token}}?entity={{entityId}}&event={{eventType}}"),
  entityId: z.string().min(1).describe("ID of the entity the event is about"),
  eventType: z.string().min(1).describe('Event type, e.g. "asset.updated"'),
  extraVars: z
    .record(z.string(), z.string())
    .optional()
    .describe("Extra template values, e.g. { token: 'abc' }"),
  filter: z
    .object({
      entityIds: z.array(z.string()).optional(),
      eventTypes: z.array(z.string()).optional(),
    })
    .optional()
    .describe("Only deliver when the event matches these entity IDs / event types"),
};

function summarizeInstance(i: Instance) {
  return {
    instanceId: i.InstanceId,
    name: i.Tags?.find((t) => t.Key === "Name")?.Value,
    type: i.InstanceType,
    state: i.State?.Name,
    availabilityZone: i.Placement?.AvailabilityZone,
    privateIp: i.PrivateIpAddress,
    publicIp: i.PublicIpAddress,
    launchTime: i.LaunchTime?.toISOString(),
  };
}

// ---------- server ----------

const server = new McpServer({ name: "devops-mcp-server", version: "0.1.0" });

server.registerTool(
  "check_url_health",
  {
    title: "Check URL health",
    description:
      "Send a GET request to a URL and report whether it is healthy, its HTTP status code and response time. Use for health endpoints and websites.",
    inputSchema: z.object({
      url: z.string().describe("Full http:// or https:// URL"),
      timeoutMs: z.number().int().min(100).max(30_000).optional().describe("Timeout in milliseconds (default 5000)"),
    }),
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  async ({ url, timeoutMs }) => ok(await checkUrlHealth(url, timeoutMs ?? 5000)),
);

server.registerTool(
  "search_runbooks",
  {
    title: "Search runbooks",
    description:
      "Search the team's Markdown runbooks for troubleshooting steps. Returns the most relevant sections with their source file. Use before giving operational advice.",
    inputSchema: z.object({
      query: z.string().min(2).describe("What you are trying to fix, e.g. 'pod CrashLoopBackOff'"),
      limit: z.number().int().min(1).max(10).optional().describe("Number of sections to return (default 3)"),
    }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async ({ query, limit }) => {
    const hits = searchRunbooks(runbooks, query, limit ?? 3);
    return ok(hits.length > 0 ? hits : { message: "No matching runbook sections found." });
  },
);

server.registerTool(
  "list_ec2_instances",
  {
    title: "List EC2 instances",
    description: "List EC2 instances in an AWS region (read-only), with name, type, state, IPs and launch time.",
    inputSchema: z.object({
      region: z.string().optional().describe(`AWS region (default ${DEFAULT_REGION})`),
      state: z.enum(["running", "stopped", "all"]).optional().describe("Filter by state (default all)"),
    }),
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  async ({ region, state }) => {
    try {
      const ec2 = new EC2Client({ region: region ?? DEFAULT_REGION });
      const filters = state && state !== "all" ? [{ Name: "instance-state-name", Values: [state] }] : undefined;
      const res = await ec2.send(new DescribeInstancesCommand({ Filters: filters, MaxResults: 50 }));
      const instances = (res.Reservations ?? []).flatMap((r) => r.Instances ?? []).map(summarizeInstance);
      return ok({ region: region ?? DEFAULT_REGION, count: instances.length, instances, truncated: Boolean(res.NextToken) });
    } catch (err) {
      return fail("Could not list EC2 instances. Check AWS credentials, region and IAM permissions (ec2:DescribeInstances).", errorMessage(err));
    }
  },
);

server.registerTool(
  "list_s3_buckets",
  {
    title: "List S3 buckets",
    description: "List the S3 buckets in the AWS account (read-only), with creation dates.",
    inputSchema: z.object({}),
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  async () => {
    try {
      const s3 = new S3Client({ region: DEFAULT_REGION });
      const res = await s3.send(new ListBucketsCommand({}));
      const buckets = (res.Buckets ?? []).map((b) => ({ name: b.Name, created: b.CreationDate?.toISOString() }));
      return ok({ count: buckets.length, buckets });
    } catch (err) {
      return fail("Could not list S3 buckets. Check AWS credentials and IAM permissions (s3:ListAllMyBuckets).", errorMessage(err));
    }
  },
);

server.registerTool(
  "preview_webhook",
  {
    title: "Preview webhook",
    description:
      "Dry run: render a webhook URL template for an event and explain whether it would be sent (filter match, missing values, host allowlist). Sends nothing.",
    inputSchema: z.object(webhookInput),
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async ({ template, entityId, eventType, extraVars, filter }) =>
    ok(planWebhook(template, { entityId, eventType, extraVars }, filter, ALLOWED_HOSTS)),
);

server.registerTool(
  "send_webhook",
  {
    title: "Send webhook",
    description:
      "Render a webhook URL template and POST the event as JSON, but only if it matches the filter, has all template values and the host is allowlisted. Retries on 5xx. Changes the outside world, so clients should ask the user first.",
    inputSchema: z.object({
      ...webhookInput,
      payload: z.record(z.string(), z.unknown()).optional().describe("Extra JSON fields to include in the body"),
    }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  },
  async ({ template, entityId, eventType, extraVars, filter, payload }) => {
    const plan = planWebhook(template, { entityId, eventType, extraVars }, filter, ALLOWED_HOSTS);
    if (!plan.willSend) return ok({ sent: false, ...plan });

    const result = await postJsonWithRetry(plan.url, {
      entityId,
      eventType,
      payload: payload ?? {},
      sentAt: new Date().toISOString(),
    });
    const response = { sent: result.ok, url: plan.url, ...result };
    return result.ok ? ok(response) : fail("Webhook delivery failed.", response);
  },
);

async function main() {
  await server.connect(new StdioServerTransport());
  console.error(
    `devops-mcp-server ready: ${runbooks.length} runbook sections loaded, webhook allowlist [${ALLOWED_HOSTS.join(", ") || "empty"}]`,
  );
}

main().catch((err) => {
  console.error("Server failed to start:", err);
  process.exit(1);
});
