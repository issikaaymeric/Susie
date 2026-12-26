import * as cache from '../cache/valkey_client.js';
import { completeWithMetadata } from '../providers/openai_compatible_client.js';
import { resolveModel } from '../providers/model_registry.js';
import { buildCodeBreakdownPrompt } from '../prompts/code_breakdown_prompt.js';
import { breakdownResponseSchema } from '../model/ai_response_model.js';
const CACHE_NAMESPACE = 'code-breakdown';
export async function codeBreakdownService({ code, language, model }) {
  const resolved = resolveModel(model);
  const cacheContent = language + ':' + code;
  const cached = await cache.get(CACHE_NAMESPACE, cacheContent, resolved.provider, resolved.id);
  if (cached) return cached;
  const completion = await completeWithMetadata(buildCodeBreakdownPrompt(code, language), { model: resolved.id });
  const result = { ...breakdownResponseSchema.parse(completion.result), model: completion.model, provider: completion.provider };
  await cache.set(CACHE_NAMESPACE, cacheContent, result, undefined, resolved.provider, resolved.id);
  return result;
}
