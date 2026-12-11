/** HTTP health check with a timeout, returning status and latency. */

export interface HealthResult {
  url: string;
  ok: boolean;
  status?: number;
  latencyMs: number;
  error?: string;
}

export async function checkUrlHealth(url: string, timeoutMs = 5000): Promise<HealthResult> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { url, ok: false, latencyMs: 0, error: "not a valid URL" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { url, ok: false, latencyMs: 0, error: "only http:// and https:// URLs are supported" };
  }

  const started = performance.now();
  try {
    const res = await fetch(parsed, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
    // Drain the body so the connection is released.
    await res.arrayBuffer().catch(() => undefined);
    return { url, ok: res.ok, status: res.status, latencyMs: Math.round(performance.now() - started) };
  } catch (err) {
    const message =
      err instanceof Error && err.name === "TimeoutError"
        ? `timed out after ${timeoutMs} ms`
        : err instanceof Error
          ? err.message
          : String(err);
    return { url, ok: false, latencyMs: Math.round(performance.now() - started), error: message };
  }
}
