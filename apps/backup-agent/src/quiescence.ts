// Before the safety backup of a restore, the API has to confirm that it sees the
// block and has no work left that may still write (QA-001 BKP-008). Writing the
// maintenance flag proves nothing: requests already being handled go on.

export interface DrainOptions {
  url: string;
  /** How long to wait for the confirmation before giving up. */
  timeoutMs: number;
  intervalMs?: number;
  requestTimeoutMs?: number;
}

/** What the last answer says; `null` is the confirmation. */
function missing(blockId: string, body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return 'resposta inválida';
  const s = body as { active?: unknown; blockId?: unknown; drained?: unknown };
  if (s.active !== true) return 'a API não vê o bloqueio de escritas';
  if (typeof s.drained !== 'boolean') return 'a API instalada não confirma o fim das escritas';
  if (s.blockId !== blockId) return 'a API não vê o bloqueio desta operação';
  return s.drained ? null : 'há escritas em curso';
}

async function ask(blockId: string, url: string, timeoutMs: number): Promise<string | null> {
  let response: Response;
  let text: string;
  try {
    response = await fetch(`${url}/api/v1/maintenance`, { signal: AbortSignal.timeout(timeoutMs), redirect: 'error' });
    text = await response.text();
  } catch {
    return 'a API está sem resposta';
  }
  if (!response.ok) return `a API respondeu HTTP ${response.status}`;
  try {
    return missing(blockId, JSON.parse(text));
  } catch {
    return 'resposta inválida';
  }
}

/** Resolves on the confirmation; throws, with the last reason, after the timeout. */
export async function waitForDrainedApi(blockId: string, options: DrainOptions): Promise<void> {
  const { url, timeoutMs, intervalMs = 250, requestTimeoutMs = 5_000 } = options;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    // Not cut to what is left of the wait: a last question with no time to be
    // answered would hide the real reason behind «no answer».
    const reason = await ask(blockId, url, requestTimeoutMs);
    if (reason === null) return;
    if (Date.now() >= deadline) throw new Error(reason);
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}
