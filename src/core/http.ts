/** POST JSON with a timeout and retries with exponential back-off on network errors and 5xx/429. */

export interface PostResult {
  ok: boolean;
  status?: number;
  attempts: number;
  error?: string;
}

export interface RetryOptions {
  retries?: number;
  timeoutMs?: number;
  baseDelayMs?: number;
  headers?: Record<string, string>;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function postJsonWithRetry(url: string, body: unknown, opts: RetryOptions = {}): Promise<PostResult> {
  const { retries = 2, timeoutMs = 10_000, baseDelayMs = 500, headers = {} } = opts;
  let lastError: string | undefined;
  let lastStatus: number | undefined;

  for (let attempt = 1; attempt <= retries + 1; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      await res.arrayBuffer().catch(() => undefined);
      lastStatus = res.status;
      if (res.ok) return { ok: true, status: res.status, attempts: attempt };
      // 4xx (except 429) will not succeed on retry.
      if (res.status < 500 && res.status !== 429) {
        return { ok: false, status: res.status, attempts: attempt, error: `receiver returned ${res.status}` };
      }
      lastError = `receiver returned ${res.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    if (attempt <= retries) await sleep(baseDelayMs * 2 ** (attempt - 1));
  }
  return { ok: false, status: lastStatus, attempts: retries + 1, error: lastError };
}
