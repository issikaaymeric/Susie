export const MODEL_CATALOG = Object.freeze({
  'kimi-k2.6': { provider: 'moonshot', label: 'Kimi K2.6', envKey: 'MOONSHOT_API_KEY', baseUrl: process.env.MOONSHOT_BASE_URL || 'https://api.moonshot.ai/v1', modelEnv: 'KIMI_MODEL_ID', defaultUpstreamModel: 'kimi-k2.6', tier: 'premium', capabilities: ['chat', 'vision'] },
  'glm-5.1': { provider: 'zhipu', label: 'GLM-5.1', envKey: 'ZHIPU_API_KEY', baseUrl: process.env.ZHIPU_BASE_URL || 'https://api.z.ai/api/paas/v4', modelEnv: 'GLM_51_MODEL_ID', defaultUpstreamModel: 'glm-5.1', requestOptions: { thinking: { type: 'enabled' } }, tier: 'reasoning', capabilities: ['chat', 'reasoning'] },
  'glm-5.3': { provider: 'zhipu', label: 'GLM-5.3', envKey: 'ZHIPU_API_KEY', baseUrl: process.env.ZHIPU_BASE_URL || 'https://api.z.ai/api/paas/v4', modelEnv: 'GLM_53_MODEL_ID', defaultUpstreamModel: 'glm-5.3', requestOptions: { thinking: { type: 'enabled' }, reasoning_effort: 'max' }, tier: 'reasoning', capabilities: ['chat', 'reasoning'] },
  'deepseek-v4.1-flash': { provider: 'deepseek', label: 'DeepSeek V4.1 Flash', envKey: 'DEEPSEEK_API_KEY', baseUrl: process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com', modelEnv: 'DEEPSEEK_MODEL_ID', defaultUpstreamModel: 'deepseek-flash', requestOptions: { thinking: { type: 'enabled' }, reasoning_effort: 'high' }, tier: 'fast', capabilities: ['chat', 'reasoning'] },
  'qwen3.8-27b': { provider: 'qwen', label: 'Qwen3.8-27B', envKey: 'QWEN_API_KEY', baseUrl: '', modelEnv: 'QWEN_MODEL_ID', defaultUpstreamModel: 'Qwen/Qwen3.8-27B', requestOptions: { chat_template_kwargs: { enable_thinking: true, preserve_thinking: true }, reasoning_effort: 'xhigh' }, tier: 'standard', capabilities: ['chat', 'vision'] },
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
  const gatewayUrl = process.env.OPENAI_COMPAT_BASE_URL?.trim();
  const isQwen = id === 'qwen3.8-27b';
  const baseUrl = gatewayUrl || (isQwen ? (process.env.QWEN_BASE_URL || definition.baseUrl) : definition.baseUrl);
  const apiKey = gatewayUrl ? process.env.OPENAI_COMPAT_API_KEY : process.env[definition.envKey];
  const upstreamModel = process.env[definition.modelEnv] || definition.defaultUpstreamModel;
  const configured = Boolean(baseUrl && (apiKey || (isQwen && process.env.QWEN_ALLOW_ANONYMOUS === 'true')));
  return { id, provider: gatewayUrl ? 'openai-compatible' : definition.provider, label: definition.label, tier: definition.tier, capabilities: definition.capabilities, baseUrl: baseUrl.replace(/\/+$/, ''), apiKey, upstreamModel, requestOptions: definition.requestOptions || {}, configured };
}
export function listModels() {
  return Object.keys(MODEL_CATALOG).map((id) => {
    const model = resolveModel(id);
    return { id, label: model.label, provider: model.provider, tier: model.tier, capabilities: model.capabilities, enabled: model.configured };
  });
}
