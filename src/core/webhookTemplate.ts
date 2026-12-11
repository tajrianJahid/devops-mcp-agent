/**
 * Webhook templating: build a webhook URL from a template such as
 *   https://hooks.example.com/{{entityType}}/{{entityId}}?event={{eventType}}
 * and decide whether an event should be delivered at all.
 *
 * Kept free of external dependencies so it can be unit tested on its own.
 */

export type TemplateVars = Record<string, string | number | boolean | undefined>;

export interface RenderResult {
  url: string;
  /** Placeholders that had no value. A URL with missing values is not sent. */
  missing: string[];
}

const PLACEHOLDER = /\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g;

/** Replace {{name}} placeholders with URL-encoded values. */
export function renderTemplate(template: string, vars: TemplateVars): RenderResult {
  const missing: string[] = [];
  const url = template.replace(PLACEHOLDER, (_match, key: string) => {
    const value = vars[key];
    if (value === undefined || value === "") {
      missing.push(key);
      return "";
    }
    return encodeURIComponent(String(value));
  });
  return { url, missing };
}

/** List the placeholder names used in a template, in order, without duplicates. */
export function templateVariables(template: string): string[] {
  const names = new Set<string>();
  for (const match of template.matchAll(PLACEHOLDER)) names.add(match[1]);
  return [...names];
}

export interface WebhookFilter {
  /** Only deliver events for these entity IDs. Empty or absent means any entity. */
  entityIds?: string[];
  /** Only deliver these event types (e.g. "asset.created"). Empty or absent means any type. */
  eventTypes?: string[];
}

export interface WebhookEvent {
  entityId: string;
  eventType: string;
}

export interface FilterDecision {
  matched: boolean;
  reason: string;
}

/** Decide whether an event matches a webhook's filter. */
export function matchesFilter(filter: WebhookFilter | undefined, event: WebhookEvent): FilterDecision {
  const entityIds = filter?.entityIds?.filter(Boolean) ?? [];
  const eventTypes = filter?.eventTypes?.filter(Boolean) ?? [];

  if (entityIds.length > 0 && !entityIds.includes(event.entityId)) {
    return { matched: false, reason: `entityId "${event.entityId}" is not in the filter list` };
  }
  if (eventTypes.length > 0 && !eventTypes.includes(event.eventType)) {
    return { matched: false, reason: `eventType "${event.eventType}" is not in the filter list` };
  }
  return { matched: true, reason: "event matches the webhook filter" };
}

/**
 * Only allow webhooks to hosts on an allowlist, over HTTPS.
 * An empty allowlist allows nothing (safe default).
 * "example.com" also allows subdomains such as "hooks.example.com".
 */
export function isHostAllowed(rawUrl: string, allowedHosts: string[]): FilterDecision {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { matched: false, reason: "not a valid URL" };
  }
  if (parsed.protocol !== "https:") {
    return { matched: false, reason: "only https:// webhook URLs are allowed" };
  }
  const host = parsed.hostname.toLowerCase();
  const allowed = allowedHosts.map((h) => h.trim().toLowerCase()).filter(Boolean);
  if (allowed.length === 0) {
    return { matched: false, reason: "no webhook hosts are allowed (set WEBHOOK_ALLOWED_HOSTS)" };
  }
  const ok = allowed.some((a) => host === a || host.endsWith(`.${a}`));
  return ok
    ? { matched: true, reason: `host "${host}" is on the allowlist` }
    : { matched: false, reason: `host "${host}" is not on the allowlist` };
}

export interface WebhookPlan {
  url: string;
  willSend: boolean;
  reasons: string[];
  missing: string[];
}

/** Combine templating, filtering and the host allowlist into one decision. */
export function planWebhook(
  template: string,
  event: WebhookEvent & { extraVars?: TemplateVars },
  filter: WebhookFilter | undefined,
  allowedHosts: string[],
): WebhookPlan {
  const vars: TemplateVars = { ...event.extraVars, entityId: event.entityId, eventType: event.eventType };
  const { url, missing } = renderTemplate(template, vars);
  const reasons: string[] = [];

  const filterDecision = matchesFilter(filter, event);
  reasons.push(filterDecision.reason);

  if (missing.length > 0) reasons.push(`missing template values: ${missing.join(", ")}`);

  const hostDecision = isHostAllowed(url, allowedHosts);
  reasons.push(hostDecision.reason);

  return {
    url,
    willSend: filterDecision.matched && missing.length === 0 && hostDecision.matched,
    reasons,
    missing,
  };
}
