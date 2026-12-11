/**
 * Human-in-the-loop policy: decide which tool calls need a person to approve them
 * before they run. Read-only tools run freely; anything that changes the outside
 * world (like sending a webhook) waits for a "yes".
 */

export interface ToolInfo {
  name: string;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    openWorldHint?: boolean;
  };
}

/**
 * A tool runs without approval only when the server marks it read-only (and not
 * destructive) and it is not on the always-approve list. Everything else asks.
 */
export function requiresApproval(tool: ToolInfo | undefined, alwaysApprove: ReadonlySet<string>): boolean {
  if (!tool) return true;
  if (alwaysApprove.has(tool.name)) return true;
  const a = tool.annotations;
  if (a?.destructiveHint === true) return true;
  if (a?.readOnlyHint === true) return false;
  // No clear read-only signal from the server: be safe and ask.
  return true;
}

/** Parse a comma-separated list from an environment variable. */
export function parseList(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}
