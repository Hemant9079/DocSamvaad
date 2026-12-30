const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';
const SECONDARY_GROQ_MODEL = 'qwen/qwen3.8-27b';
const FAST_GROQ_MODEL = 'openai/gpt-oss-20b';

export type RedactionMap = Array<[placeholder: string, original: string]>;

export function groqConfigured(): boolean {
  return Boolean(process.env.GROQ_API_KEY?.trim());
}

export function groqModels(preferFast = false): string[] {
  const configured = process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL;
  const ordered = preferFast
    ? [FAST_GROQ_MODEL, SECONDARY_GROQ_MODEL, configured, DEFAULT_GROQ_MODEL]
    : [configured, DEFAULT_GROQ_MODEL, SECONDARY_GROQ_MODEL, FAST_GROQ_MODEL];
  return [...new Set(ordered.filter(Boolean))];
}

/**
 * Redacts personal emails, phone numbers, and profile URLs before calling the fallback provider.
 */
export function redactPii(input: string): { redacted: string; map: RedactionMap } {
  const map: RedactionMap = [];
  const seen = new Map<string, string>();
  const replaceWith = (kind: string) => (match: string) => {
    const existing = seen.get(match);
    if (existing) return existing;
    const token = `__${kind}_${map.length}__`;
    seen.set(match, token);
    map.push([token, match]);
    return token;
  };

  let redacted = input
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, replaceWith('EMAIL'))
    .replace(/https?:\/\/(?:www\.)?(?:linkedin|github)\.com\/[^\s"'\\),}]+/gi, replaceWith('URL'))
    .replace(/(?:linkedin|github)\.com\/[\w\-/]+/gi, replaceWith('URL'))
    .replace(/(?<!\w)\+?\d[\d\s\-().]{8,16}\d(?!\w)/g, (match) => {
      const digits = match.replace(/\D/g, '');
      // Avoid redacting date ranges such as "2023 - 2027".
      if (digits.length < 10 || digits.length > 15) return match;
      return replaceWith('PHONE')(match);
    });

  return { redacted, map };
}

export function restorePii(output: string, map: RedactionMap): string {
  let restored = output;
  for (const [token, original] of map) {
    restored = restored.split(token).join(original);
  }
  return restored;
}

// Hold only a trailing fragment that could become a known placeholder.
function pendingPlaceholderLength(text: string, map: RedactionMap): number {
  // A complete token's closing underscores cannot start another token.
  let lastEnd = 0;
  for (const [token] of map) {
    const index = text.lastIndexOf(token);
    if (index >= 0) lastEnd = Math.max(lastEnd, index + token.length);
  }
  let pending = 0;
  for (const [token] of map) {
    for (let length = Math.min(token.length - 1, text.length - lastEnd); length > pending; length--) {
      if (text.endsWith(token.slice(0, length))) {
        pending = length;
        break;
      }
    }
  }
  return pending;
}

type GroqResponse = {
  choices?: Array<{
    finish_reason?: string;
    message?: { content?: string };
    delta?: { content?: string };
  }>;
};

export async function callGroqText({
  systemPrompt,
  userPrompt,
  jsonMode = false,
  maxTokens = 2048,
  temperature = 0.2,
  timeoutMs = 14_000,
  preferFast = false,
}: {
  systemPrompt: string;
  userPrompt: string;
  jsonMode?: boolean;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  preferFast?: boolean;
}): Promise<{ text: string | null; finishReason?: string }> {
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key) return { text: null };

  const { redacted, map } = redactPii(userPrompt);
  for (const model of groqModels(preferFast)) {
    let response: Response;
    try {
      response = await fetch(GROQ_ENDPOINT, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${key}`,
        },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: redacted },
          ],
          temperature,
          max_tokens: maxTokens,
          ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
        }),
      });
    } catch (error) {
      console.warn('Groq fallback failed', { model, error: error instanceof Error ? error.name : 'Unknown' });
      continue;
    }

    if (!response.ok) {
      console.warn('Groq fallback rejected', { model, status: response.status });
      if (response.status === 429 || response.status >= 500 || response.status === 404) continue;
      return { text: null };
    }

    const data = await response.json().catch(() => null) as GroqResponse | null;
    const rawText = data?.choices?.[0]?.message?.content?.trim();
    const finishReason = data?.choices?.[0]?.finish_reason === 'length' ? 'MAX_TOKENS' : data?.choices?.[0]?.finish_reason;
    if (!rawText) continue;
    return { text: restorePii(rawText, map), finishReason };
  }
  return { text: null };
}

export async function streamGroqText({
  systemPrompt,
  userPrompt,
  maxTokens = 1024,
  temperature = 0.2,
  timeoutMs = 18_000,
  onDelta,
}: {
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  onDelta: (chunk: string) => void;
}): Promise<string | null> {
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key) return null;

  const { redacted, map } = redactPii(userPrompt);
  for (const model of groqModels(false)) {
    let response: Response;
    try {
      response = await fetch(GROQ_ENDPOINT, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${key}`,
        },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({
          model,
          stream: true,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: redacted },
          ],
          temperature,
          max_tokens: maxTokens,
        }),
      });
    } catch (error) {
      console.warn('Groq stream fallback failed', { model, error: error instanceof Error ? error.name : 'Unknown' });
      continue;
    }

    if (!response.ok || !response.body) {
      console.warn('Groq stream fallback rejected', { model, status: response.status });
      if (response.status === 429 || response.status >= 500 || response.status === 404) continue;
      return null;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let accumulated = '';
    let pending = '';
    let emitted = false;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split(/\r?\n\r?\n/);
        buffer = events.pop() ?? '';
        for (const event of events) {
          for (const line of event.split(/\r?\n/)) {
            if (!line.startsWith('data:')) continue;
            const payload = line.slice(5).trim();
            if (!payload || payload === '[DONE]') continue;
            let parsed: GroqResponse;
            try {
              parsed = JSON.parse(payload) as GroqResponse;
            } catch {
              continue;
            }
            const delta = parsed.choices?.[0]?.delta?.content;
            if (delta) {
              accumulated += delta;
              pending += delta;
              const end = pending.length - pendingPlaceholderLength(pending, map);
              if (end > 0) {
                emitted = true;
                onDelta(restorePii(pending.slice(0, end), map));
                pending = pending.slice(end);
              }
            }
          }
        }
      }
      if (pending) onDelta(pending);
      return accumulated ? restorePii(accumulated, map) : null;
    } catch (error) {
      console.warn('Groq stream interrupted', { model, error: error instanceof Error ? error.name : 'Unknown' });
      if (emitted) return null;
      continue;
    } finally {
      reader.releaseLock();
    }
  }
  return null;
}
