import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";

export type Message = { role: "system" | "user" | "assistant"; content: string };

export type Completion = { text: string; ms: number; cached: boolean };

export type ProviderOptions = {
  model: string;
  maxTokens: number;
  /** Dossier de cache; le cache rend les ré-exécutions gratuites et instantanées. */
  cacheDir: string | null;
  jsonSchema?: { name: string; schema: unknown };
  /** Délai max par requête. Les modèles à raisonnement peuvent être lents. */
  timeoutMs?: number;
  retries?: number;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Erreurs qui valent la peine d'être retentées: réseau, surcharge, quota. */
function isRetryable(err: unknown): boolean {
  if (err instanceof HttpError) return err.status === 429 || err.status >= 500;
  const message = err instanceof Error ? `${err.message} ${err.cause ?? ""}` : String(err);
  return /terminated|fetch failed|ECONNRESET|ETIMEDOUT|EPIPE|socket hang up|aborted/i.test(message);
}

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function cacheKey(model: string, messages: Message[], schema: unknown, maxTokens: number): string {
  return createHash("sha256")
    .update(JSON.stringify({ model, messages, schema, maxTokens }))
    .digest("hex")
    .slice(0, 32);
}

export async function complete(
  messages: Message[],
  options: ProviderOptions,
): Promise<Completion> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) {
    throw new Error(
      "OPENROUTER_API_KEY absente. Exportez-la ou placez-la dans un .env chargé par votre shell.",
    );
  }

  const hash = cacheKey(options.model, messages, options.jsonSchema ?? null, options.maxTokens);
  const cacheFile = options.cacheDir ? join(options.cacheDir, `${hash}.json`) : null;

  if (cacheFile) {
    const hit = await readFile(cacheFile, "utf8").catch(() => null);
    if (hit) return { ...(JSON.parse(hit) as { text: string; ms: number }), cached: true };
  }

  const timeoutMs = options.timeoutMs ?? 180_000;
  const retries = options.retries ?? 3;

  const body = JSON.stringify({
      model: options.model,
      max_tokens: options.maxTokens,
      messages,
      ...(options.jsonSchema
        ? {
            response_format: {
              type: "json_schema",
              json_schema: { name: options.jsonSchema.name, strict: true, schema: options.jsonSchema.schema },
            },
          }
        : {}),
  });

  const started = Date.now();
  let lastError: unknown = null;
  let text: string | null = null;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (attempt > 0) await sleep(Math.min(2 ** attempt * 1000, 15_000));

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body,
        signal: controller.signal,
      });

      if (!res.ok) {
        const detail = (await res.text().catch(() => "")).slice(0, 200);
        throw new HttpError(res.status, `OpenRouter ${res.status}: ${detail}`);
      }

      const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      text = data.choices?.[0]?.message?.content ?? "";
      lastError = null;
      break;
    } catch (err) {
      lastError = err;
      if (!isRetryable(err)) break;
    } finally {
      clearTimeout(timer);
    }
  }

  if (lastError !== null || text === null) {
    const detail = lastError instanceof Error ? lastError.message : String(lastError);
    throw new Error(`${detail} (après ${retries} reprises)`);
  }

  const result = { text, ms: Date.now() - started };

  if (cacheFile) {
    await mkdir(options.cacheDir!, { recursive: true });
    await writeFile(cacheFile, JSON.stringify(result));
  }

  return { ...result, cached: false };
}
