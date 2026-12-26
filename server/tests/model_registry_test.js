import { describe, it, expect, vi, afterEach } from 'vitest';
import { resolveModel, listModels, getHuggingFaceModels } from '../providers/model_registry.js';
import { buildCacheKey } from '../cache/valkey_client.js';
import { completeWithMetadata } from '../providers/openai_compatible_client.js';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('Hugging Face model registry', () => {
  it('resolves all canonical Susie model IDs to Hugging Face repository IDs', () => {
    expect(resolveModel('kimi-k2.6').repositoryId).toBe('moonshotai/Kimi-K2.6');
    expect(resolveModel('glm-5.1').repositoryId).toBe('zai-org/GLM-5.1');
    expect(resolveModel('glm-5.3').repositoryId).toBe('zai-org/GLM-5.3');
    expect(resolveModel('deepseek-v4.1-flash').repositoryId).toBe('deepseek-ai/DeepSeek-V4.1-Flash');
    expect(resolveModel('qwen3.8-27b').repositoryId).toBe('Qwen/Qwen3.8-27B');
    expect(resolveModel('deepseek-flash').id).toBe('deepseek-v4.1-flash');
  });
  it('rejects model IDs outside the allowlist', () => {
    expect(() => resolveModel('unlisted-model')).toThrow('MODEL_NOT_ALLOWED');
  });
  it('uses a single HF token and the unified router endpoint', () => {
    vi.stubEnv('HF_TOKEN', 'hf-test-token');
    const model = resolveModel('deepseek-v4.1-flash');
    expect(model.apiKey).toBe('hf-test-token');
    expect(model.baseUrl).toBe('https://router.huggingface.co/v1');
    expect(model.configured).toBe(true);
  });
  it('routes GLM directly to Z.AI when GLM_API_KEY is configured', () => {
    vi.stubEnv('GLM_API_KEY', 'zai-test-key');
    vi.stubEnv('HF_TOKEN', '');
    const model = resolveModel('glm-5.3');
    expect(model.provider).toBe('zai');
    expect(model.apiKey).toBe('zai-test-key');
    expect(model.baseUrl).toBe('https://api.z.ai/api/paas/v4');
    expect(model.upstreamModel).toBe('glm-5.3');
    expect(model.configured).toBe(true);
  });
  it('keeps Hugging Face routing for GLM when no Z.AI key is configured', () => {
    vi.stubEnv('GLM_API_KEY', '');
    vi.stubEnv('HF_TOKEN', 'hf-test-token');
    const model = resolveModel('glm-5.3');
    expect(model.provider).toBe('huggingface');
    expect(model.apiKey).toBe('hf-test-token');
    expect(model.upstreamModel).toBe('zai-org/GLM-5.3');
  });
  it('advertises configured Z.AI models without exposing the key', async () => {
    const apiKey = 'zai-test-secret';
    vi.stubEnv('GLM_API_KEY', apiKey);
    vi.stubEnv('HF_TOKEN', '');
    const models = await listModels();
    const glm = models.find((model) => model.id === 'glm-5.3');
    expect(glm).toMatchObject({ enabled: true, availability: 'available', provider: 'zai' });
    expect(JSON.stringify(models)).not.toContain(apiKey);
  });
  it('supports optional provider pinning and routing policy', () => {
    vi.stubEnv('HF_TOKEN', 'hf-test-token');
    vi.stubEnv('HF_DEEPSEEK_PROVIDER', 'together');
    expect(resolveModel('deepseek-v4.1-flash').upstreamModel).toBe('deepseek-ai/DeepSeek-V4.1-Flash:together');
    vi.stubEnv('HF_DEEPSEEK_PROVIDER', '');
    vi.stubEnv('HF_ROUTING_POLICY', 'cheapest');
    expect(resolveModel('deepseek-v4.1-flash').upstreamModel).toBe('deepseek-ai/DeepSeek-V4.1-Flash:cheapest');
  });
  it('discovers served models and does not expose credentials', async () => {
    vi.stubEnv('HF_TOKEN', 'hf-test-token');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: [{ id: 'deepseek-ai/DeepSeek-V4.1-Flash' }] }) }));
    const models = await listModels();
    const deepseek = models.find((model) => model.id === 'deepseek-v4.1-flash');
    expect(deepseek.enabled).toBe(true);
    expect(deepseek.availability).toBe('available');
    expect(JSON.stringify(models)).not.toContain('hf-test-token');
  });
  it('fails closed when Hugging Face model discovery is unavailable', async () => {
    vi.stubEnv('HF_TOKEN', 'hf-test-token');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network failure')));
    const result = await getHuggingFaceModels({ forceRefresh: true });
    expect(result.checked).toBe(false);
  });
  it('isolates cache keys by provider and canonical model as well as prompt hash', () => {
    const a = buildCacheKey('chat', 'same prompt', 'huggingface', 'kimi-k2.6');
    const b = buildCacheKey('chat', 'same prompt', 'huggingface', 'glm-5.3');
    const c = buildCacheKey('chat', 'different prompt', 'huggingface', 'kimi-k2.6');
    expect(a).not.toBe(b);
    expect(a).not.toBe(c);
  });
  it('fails safely when HF token is missing', async () => {
    vi.stubEnv('HF_TOKEN', '');
    vi.stubGlobal('fetch', vi.fn());
    await expect(completeWithMetadata({ system: 's', user: 'u' }, { model: 'kimi-k2.6' })).rejects.toMatchObject({ code: 'PROVIDER_NOT_CONFIGURED', statusCode: 503 });
    expect(fetch).not.toHaveBeenCalled();
  });
});
