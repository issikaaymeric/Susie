import { describe, it, expect, vi, afterEach } from 'vitest';
import { resolveModel, listModels } from '../providers/model_registry.js';
import { buildCacheKey } from '../cache/valkey_client.js';
import { completeWithMetadata } from '../providers/openai_compatible_client.js';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('multi-model registry', () => {
  it('resolves every canonical model and known aliases', () => {
    for (const id of ['kimi-k2.6','glm-5.1','glm-5.3','deepseek-v4.1-flash','qwen3.8-27b']) {
      expect(resolveModel(id).id).toBe(id);
    }
    expect(resolveModel('deepseek-flash').id).toBe('deepseek-v4.1-flash');
  });
  it('rejects model IDs outside the allowlist', () => {
    expect(() => resolveModel('unlisted-model')).toThrow('MODEL_NOT_ALLOWED');
  });
  it('keeps the existing DeepSeek key as the migration fallback', () => {
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-only-key');
    expect(resolveModel('deepseek-v4.1-flash').configured).toBe(true);
  });
  it('reports enabled state without exposing credentials', () => {
    vi.stubEnv('MOONSHOT_API_KEY', 'test-only-key');
    const kimi = listModels().find((m) => m.id === 'kimi-k2.6');
    expect(kimi.enabled).toBe(true);
    expect(JSON.stringify(kimi)).not.toContain('test-only-key');
  });
  it('isolates cache keys by provider and canonical model as well as prompt hash', () => {
    const a = buildCacheKey('chat', 'same prompt', 'moonshot', 'kimi-k2.6');
    const b = buildCacheKey('chat', 'same prompt', 'zhipu', 'glm-5.3');
    const c = buildCacheKey('chat', 'different prompt', 'moonshot', 'kimi-k2.6');
    expect(a).not.toBe(b);
    expect(a).not.toBe(c);
  });
  it('fails safely when a provider key is missing without exposing secrets', async () => {
    vi.stubEnv('MOONSHOT_API_KEY', '');
    vi.stubGlobal('fetch', vi.fn());
    await expect(completeWithMetadata({ system: 's', user: 'u' }, { model: 'kimi-k2.6' })).rejects.toMatchObject({ code: 'PROVIDER_NOT_CONFIGURED', statusCode: 503 });
    expect(fetch).not.toHaveBeenCalled();
  });
});
