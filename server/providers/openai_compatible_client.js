import { RateLimiter } from './rate_limiter.js';
import { resolveModel } from './model_registry.js';

const limiters = new Map();
const DEFAULT_TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS) || 45000;
function getLimiter(provider) {
  if (!limiters.has(provider)) limiters.set(provider, new RateLimiter({ maxPerInterval: Number(process.env.LLM_MAX_PER_SECOND) || 5, intervalMs: 1000 }));
  return limiters.get(provider);
}
function parseJsonContent(content) {
  if (typeof content !== 'string') return content;
  const cleaned = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(cleaned); } catch { throw new Error('LLM_INVALID_JSON_RESPONSE'); }
}
export class ProviderConfigurationError extends Error {
  constructor(model) { super('Provider is not configured for model: ' + model); this.code = 'PROVIDER_NOT_CONFIGURED'; this.statusCode = 503; }
}
/** OpenAI-compatible chat completions adapter. Secrets are never included in errors or logs. */
export async function completeWithMetadata(prompt, options = {}) {
  const resolved = resolveModel(options.model);
  if (!resolved.configured) throw new ProviderConfigurationError(resolved.id);
  const payload = {
    model: resolved.upstreamModel,
    messages: prompt.messages || [{ role: 'system', content: prompt.system }, { role: 'user', content: prompt.user }],
    ...resolved.requestOptions,
    max_tokens: options.maxTokens || 1024,
    ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
    ...(options.reasoningEffort ? { reasoning_effort: options.reasoningEffort } : {}),
    ...(options.thinking !== undefined ? { thinking: options.thinking } : {}),
    ...(options.responseFormat !== false ? { response_format: { type: 'json_object' } } : {}),
  };
  const response = await getLimiter(resolved.provider).schedule(() => fetch(resolved.baseUrl + '/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(resolved.apiKey ? { Authorization: 'Bearer ' + resolved.apiKey } : {}) },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(options.timeoutMs || DEFAULT_TIMEOUT_MS),
  }));
  if (!response.ok) {
    const error = new Error('LLM_UPSTREAM_HTTP_' + response.status);
    error.statusCode = response.status === 429 ? 503 : 502;
    throw error;
  }
  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) throw new Error('LLM_EMPTY_RESPONSE');
  return { result: parseJsonContent(content), model: resolved.id, provider: resolved.provider };
}
/** SSE streaming adapter for callers that need token deltas. */
export async function* streamChat(messages, options = {}) {
  const resolved = resolveModel(options.model);
  if (!resolved.configured) throw new ProviderConfigurationError(resolved.id);
  const response = await fetch(resolved.baseUrl + '/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(resolved.apiKey ? { Authorization: 'Bearer ' + resolved.apiKey } : {}) },
    body: JSON.stringify({ model: resolved.upstreamModel, messages, ...resolved.requestOptions, stream: true }),
    signal: AbortSignal.timeout(options.timeoutMs || DEFAULT_TIMEOUT_MS),
  });
  if (!response.ok || !response.body) throw new Error('LLM_STREAM_HTTP_' + response.status);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') return;
      try { const chunk = JSON.parse(data); const delta = chunk.choices?.[0]?.delta?.content; if (delta) yield delta; } catch { /* ignore malformed SSE frames */ }
    }
  }
}
