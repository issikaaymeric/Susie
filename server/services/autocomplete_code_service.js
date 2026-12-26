import * as cache from '../cache/valkey_client.js';
import { completeWithMetadata } from '../providers/openai_compatible_client.js';
import { resolveModel } from '../providers/model_registry.js';
import { buildAutocompletePrompt } from '../prompts/autocomplete_prompt.js';
import { autocompleteResponseSchema } from '../model/ai_response_model.js';
const CACHE_NAMESPACE = 'autocomplete';
const AUTOCOMPLETE_TTL_SECONDS = 60;
export async function autocompleteCodeService({ codePrefix, language, model }) {
  const resolved = resolveModel(model);
  const cacheContent = language + ':' + codePrefix;
  const cached = await cache.get(CACHE_NAMESPACE, cacheContent, resolved.provider, resolved.id);
  if (cached) return cached;
  const prompt = buildAutocompletePrompt(codePrefix, language);
  const completion = await completeWithMetadata(prompt, { model: resolved.id, maxTokens: 256 });
  const result = { ...autocompleteResponseSchema.parse(completion.result), model: completion.model, provider: completion.provider };
  await cache.set(CACHE_NAMESPACE, cacheContent, result, AUTOCOMPLETE_TTL_SECONDS, resolved.provider, resolved.id);
  return result;
}
