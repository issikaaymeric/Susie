import crypto from 'node:crypto';

const HF_BASE_URL = (process.env.HF_BASE_URL || 'https://router.huggingface.co/v1').replace(/\/+$/, '');
const ZAI_BASE_URL = (process.env.ZAI_BASE_URL || 'https://api.z.ai/api/paas/v4').replace(/\/+$/, '');
const AVAILABILITY_TTL_MS = Number(process.env.HF_MODELS_CACHE_TTL_MS) || 5 * 60 * 1000;
let availabilityCache = { expiresAt: 0, ids: new Set(), checked: false, tokenHash: '' };

export const MODEL_CATALOG = Object.freeze({
  'kimi-k2.6': { label: 'Kimi K2.6', modelEnv: 'HF_KIMI_MODEL_ID', providerEnv: 'HF_KIMI_PROVIDER', defaultModel: 'moonshotai/Kimi-K2.6', tier: 'premium', capabilities: ['chat', 'vision'] },
  'glm-5.1': { label: 'GLM-5.1', modelEnv: 'HF_GLM_51_MODEL_ID', providerEnv: 'HF_GLM_51_PROVIDER', zaiModelEnv: 'ZAI_GLM_51_MODEL_ID', defaultModel: 'zai-org/GLM-5.1', defaultZaiModel: 'glm-5.1', tier: 'reasoning', capabilities: ['chat', 'reasoning'] },
  'glm-5.3': { label: 'GLM-5.3', modelEnv: 'HF_GLM_53_MODEL_ID', providerEnv: 'HF_GLM_53_PROVIDER', zaiModelEnv: 'ZAI_GLM_53_MODEL_ID', defaultModel: 'zai-org/GLM-5.3', defaultZaiModel: 'glm-5.3', tier: 'reasoning', capabilities: ['chat', 'reasoning'] },
  'deepseek-v4.1-flash': { label: 'DeepSeek V4.1 Flash', modelEnv: 'HF_DEEPSEEK_MODEL_ID', providerEnv: 'HF_DEEPSEEK_PROVIDER', defaultModel: 'deepseek-ai/DeepSeek-V4.1-Flash', tier: 'fast', capabilities: ['chat', 'reasoning'] },
  'qwen3.8-27b': { label: 'Qwen3.8-27B', modelEnv: 'HF_QWEN_MODEL_ID', providerEnv: 'HF_QWEN_PROVIDER', defaultModel: 'Qwen/Qwen3.8-27B', tier: 'standard', capabilities: ['chat', 'vision'] },
});
export const MODEL_ALIASES = Object.freeze({ 'kimi-k2': 'kimi-k2.6', kimi: 'kimi-k2.6', 'glm-5': 'glm-5.3', 'deepseek-flash': 'deepseek-v4.1-flash', qwen: 'qwen3.8-27b' });
export const DEFAULT_MODEL = process.env.DEFAULT_MODEL || 'deepseek-v4.1-flash';

export function resolveModel(requestedModel = DEFAULT_MODEL) {
  const requested = typeof requestedModel === 'string' ? requestedModel.trim().toLowerCase() : '';
  const id = MODEL_ALIASES[requested] || requested || DEFAULT_MODEL;
  const definition = MODEL_CATALOG[id];
  if (!definition) {
    const error = new Error('MODEL_NOT_ALLOWED');
    error.code = 'MODEL_NOT_ALLOWED';
    error.statusCode = 400;
    throw error;
  }
  const zaiApiKey = definition.zaiModelEnv ? process.env.GLM_API_KEY : undefined;
  const apiKey = zaiApiKey || process.env.HF_TOKEN;
  const provider = zaiApiKey ? 'zai' : 'huggingface';
  const rawModel = zaiApiKey
    ? (process.env[definition.zaiModelEnv] || definition.defaultZaiModel)
    : (process.env[definition.modelEnv] || definition.defaultModel);
  const baseUrl = zaiApiKey ? ZAI_BASE_URL : HF_BASE_URL;
  const policy = (process.env.HF_ROUTING_POLICY || '').trim().toLowerCase();
  const hfProvider = process.env[definition.providerEnv]?.trim();
  const suffix = provider === 'huggingface'
    ? (hfProvider ? ':' + hfProvider : (policy === 'fastest' || policy === 'cheapest' ? ':' + policy : ''))
    : '';
  return {
    id, provider, label: definition.label, tier: definition.tier,
    capabilities: definition.capabilities, baseUrl, apiKey,
    upstreamModel: rawModel + suffix, repositoryId: rawModel,
    configured: Boolean(apiKey),
  };
}

export async function getHuggingFaceModels({ forceRefresh = false } = {}) {
  if (!process.env.HF_TOKEN) return { ids: new Set(), checked: false, error: 'HF_TOKEN_MISSING' };
  const tokenHash = crypto.createHash('sha256').update(process.env.HF_TOKEN).digest('hex');
  if (!forceRefresh && availabilityCache.tokenHash === tokenHash && availabilityCache.expiresAt > Date.now()) return { ids: availabilityCache.ids, checked: availabilityCache.checked };
  try {
    const response = await fetch(HF_BASE_URL + '/models', {
      headers: { Authorization: 'Bearer ' + process.env.HF_TOKEN },
      signal: AbortSignal.timeout(Number(process.env.HF_MODELS_TIMEOUT_MS) || 10000),
    });
    if (!response.ok) throw new Error('HF_MODELS_HTTP_' + response.status);
    const body = await response.json();
    const ids = new Set((Array.isArray(body?.data) ? body.data : []).map((item) => item?.id).filter((id) => typeof id === 'string'));
    availabilityCache = { ids, checked: true, tokenHash, expiresAt: Date.now() + AVAILABILITY_TTL_MS };
    return { ids, checked: true };
  } catch (error) {
    // Fail closed: never advertise a model as available when discovery could not verify it.
    return { ids: new Set(), checked: false, error: error.message.startsWith('HF_MODELS_HTTP_') ? error.message : 'HF_MODELS_UNAVAILABLE' };
  }
}

export async function assertModelAvailable(model) {
  const resolved = resolveModel(model);
  if (!resolved.configured) {
    const error = new Error(
      resolved.id.startsWith('glm-')
        ? 'Neither GLM_API_KEY nor HF_TOKEN is configured for this GLM model'
        : 'HF_TOKEN is not configured',
    );
    error.code = 'PROVIDER_NOT_CONFIGURED';
    error.statusCode = 503;
    throw error;
  }
  if (resolved.provider === 'zai') return resolved;
  const availability = await getHuggingFaceModels();
  if (!availability.checked || !availability.ids.has(resolved.repositoryId)) {
    const error = new Error('Model is not currently served by Hugging Face Inference Providers: ' + resolved.repositoryId);
    error.code = 'MODEL_NOT_AVAILABLE';
    error.statusCode = 503;
    throw error;
  }
  return resolved;
}

export async function listModels() {
  const availability = await getHuggingFaceModels();
  return Object.keys(MODEL_CATALOG).map((id) => {
    const model = resolveModel(id);
    const available = model.provider === 'zai' || (availability.checked && availability.ids.has(model.repositoryId));
    return {
      id, label: model.label, provider: model.provider, tier: model.tier,
      capabilities: model.capabilities, enabled: Boolean(model.configured && available),
      availability: !model.configured ? 'token_required' : (model.provider === 'zai' ? 'available' : (!availability.checked ? 'unverified' : (available ? 'available' : 'not_served'))),
      upstreamModel: model.repositoryId,
    };
  });
}
