# DevOps Assistant: Claude AI agent with a custom MCP server

[![CI](https://github.com/tajrianJahid/devops-mcp-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/tajrianJahid/devops-mcp-agent/actions/workflows/ci.yml)

An AI agent that helps with everyday DevOps work. It uses **Claude** for reasoning and a custom **Model Context Protocol (MCP) server** for its tools. It can check service health, search your team's runbooks, look up AWS resources and send templated webhooks. Anything that changes the outside world waits for your approval.

Built with TypeScript, the official MCP TypeScript SDK and the Anthropic SDK.

## What it can do

| Tool | What it does | Needs approval? |
|---|---|---|
| `check_url_health` | GET a URL and report status code and response time | No (read-only) |
| `search_runbooks` | Search Markdown runbooks and return the most relevant sections (basic RAG) | No (read-only) |
| `list_ec2_instances` | List EC2 instances in a region, filtered by state | No (read-only) |
| `list_s3_buckets` | List S3 buckets in the account | No (read-only) |
| `preview_webhook` | Dry run: render a webhook URL template and explain whether it would be sent | No (read-only) |
| `send_webhook` | Send the event as JSON, only if it matches the filter and the host is allowlisted, with retries | **Yes** |

### Demo: Claude Code using this MCP server

Claude calls the server's `check_url_health` and `search_runbooks` tools (a real HTTP check and a search of the sample runbooks) and answers from the results:

![Claude Code calling the devops MCP server's tools](docs/demo-claude-code.png)

### Example session with the agent CLI

```text
you › Our staging API feels slow. Is https://staging.example.com/health OK, and what should I check?
  → check_url_health
  → search_runbooks

The health endpoint returned 200 but took 2,340 ms, which is slow.
From the "EC2 instance with high CPU" runbook:
- Check whether the instance is a burstable type (t3/t4g) and out of CPU credits
- Find the busy process with SSM Session Manager and `top`
...

you › Notify the on-call webhook that asset 42 was updated
  → preview_webhook
The webhook will be sent to https://webhook.site/<token>?entity=42 (filter matched, host allowlisted).

⚠️  The agent wants to run "send_webhook" with: { ... }
Allow this action? (y/N) y
  → send_webhook
Sent successfully (HTTP 200, 1 attempt).
```

*(Illustrative output. Responses vary.)*

## Architecture

```mermaid
flowchart LR
    U[You in the terminal] -->|question| A[Agent CLI<br/>conversation memory<br/>approval gate<br/>audit log]
    A -->|messages + tool list| C[Claude API]
    C -->|tool_use requests| A
    A -->|MCP over stdio| S[DevOps MCP server]
    S --> H[HTTP health checks]
    S --> R[Runbook search<br/>TF-IDF over Markdown]
    S --> W[Webhook templating<br/>filter + allowlist + retries]
    S --> AWS[AWS SDK<br/>EC2 / S3 read-only]
```

How one message is handled:

1. The agent sends the conversation and the MCP server's tool list to Claude.
2. Claude decides which tools it needs. The agent runs them through the MCP client. Tools that are not marked read-only (like `send_webhook`) ask you first.
3. The results go back to Claude, and the loop repeats until Claude answers, up to a step limit.

Because the tools live in a standard MCP server, the same server also works with **Claude Desktop**, the **MCP Inspector** or any other MCP client.

## Safety and reliability

- **Human in the loop:** tools marked destructive or not read-only need a "y" before they run. You can force approval for any tool with `AGENT_ALWAYS_APPROVE`.
- **Webhook allowlist:** webhooks only go to `https://` hosts listed in `WEBHOOK_ALLOWED_HOSTS`. An empty list blocks all webhooks.
- **Filters and templating:** a webhook is only sent when the event matches its entity/event-type filter and every template value is present.
- **Prompt-injection guard:** the system prompt tells Claude to treat tool output as data, never as instructions. The approval gate is the hard stop.
- **Read-only AWS access:** the AWS tools only describe and list. Use a read-only IAM user or profile.
- **Retries and timeouts:** the Claude client retries API errors; webhooks retry 5xx/429 with exponential back-off; health checks and webhooks have timeouts.
- **Audit log:** every tool call and approval decision is written to `logs/audit.jsonl`.
- **Step limit:** the agent stops after `AGENT_MAX_STEPS` tool rounds per message.

## Getting started

**Requirements:** Node.js 22.9 or newer, an [Anthropic API key](https://platform.claude.com/docs/en/get-api-key) for the agent (the MCP server alone needs no key, see [Claude Code](#use-the-mcp-server-with-claude-code-no-api-key-needed) below), and optionally AWS credentials for the EC2/S3 tools.

```bash
git clone https://github.com/tajrianJahid/devops-mcp-agent.git
cd devops-mcp-agent

npm install

cp .env.example .env      # then add your ANTHROPIC_API_KEY
npm run build
npm run agent
```

Commands inside the agent: `/tools` lists the tools, `/reset` clears the conversation, `/exit` quits.

For development without building: `npm run dev`.

### Try the webhook tools

1. Open [webhook.site](https://webhook.site) and copy your unique URL token.
2. Ask the agent: *"Send an asset.updated webhook for entity 42 using the template `https://webhook.site/{{token}}?entity={{entityId}}` with token `<your token>`."*
3. Approve it, then watch the request arrive on webhook.site.

### Use the MCP server with Claude Code (no API key needed)

The MCP server has no AI inside, so any MCP client can use its tools. After `npm run build`, register it with [Claude Code](https://claude.com/claude-code) from the project folder:

```bash
claude mcp add devops -e WEBHOOK_ALLOWED_HOSTS=webhook.site -- node "$(pwd)/dist/server/index.js"
```

Start a new Claude Code session in the folder, run `/mcp` to check that `devops` is connected, then ask something like *"Use the devops tools to search the runbooks for CrashLoopBackOff."* Claude Code asks before each tool call.

### Use the MCP server with Claude Desktop

After `npm run build`, add this to Claude Desktop's `claude_desktop_config.json` and restart it:

```json
{
  "mcpServers": {
    "devops": {
      "command": "node",
      "args": ["/absolute/path/to/devops-mcp-agent/dist/server/index.js"],
      "env": {
        "WEBHOOK_ALLOWED_HOSTS": "webhook.site",
        "AWS_REGION": "us-east-1"
      }
    }
  }
}
```

### Inspect the server

```bash
npm run inspect   # opens the MCP Inspector to call each tool by hand
```

## Tests

The core logic (webhook templating, filters and allowlist, runbook search, approval policy, health checks, retries) has unit tests with Node's built-in test runner:

```bash
npm test
```

## Docker

```bash
docker build -t devops-mcp-agent .
docker run -it --env-file .env devops-mcp-agent
```

## Project structure

```text
src/
  agent/index.ts         Claude agent CLI: tool loop, approval gate, memory, audit log
  server/index.ts        MCP server: registers the tools
  core/                  Framework-free logic, unit tested
    webhookTemplate.ts   URL templating, event filters, host allowlist
    runbooks.ts          Markdown chunking + TF-IDF search
    approval.ts          Human-in-the-loop policy
    health.ts            HTTP health check with timeout
    http.ts              JSON POST with retries and back-off
runbooks/                Sample runbooks the agent can search
tests/                   Unit tests
```

## Ideas for next steps

- A web chat UI (React) on top of the same agent loop
- Embedding-based search (pgvector) instead of TF-IDF for larger runbook collections
- More tools: CloudWatch alarms, `kubectl get pods`, GitHub Actions run status
- HTTP transport so the MCP server can run remotely

## License

MIT
