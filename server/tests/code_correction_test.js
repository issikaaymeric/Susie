import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('../cache/valkey_client.js', () => ({ get: vi.fn(), set: vi.fn() }));
vi.mock('../providers/openai_compatible_client.js', () => ({ completeWithMetadata: vi.fn() }));
import * as cache from '../cache/valkey_client.js';
import { completeWithMetadata } from '../providers/openai_compatible_client.js';
import { codeCorrectionService } from '../services/code_correction_service.js';
describe('codeCorrectionService', () => {
 beforeEach(() => vi.clearAllMocks());
 it('returns corrected code and explanation on cache miss', async () => {
  cache.get.mockResolvedValue(null);
  completeWithMetadata.mockResolvedValue({ result: { correctedCode: 'const x = 1;', explanation: 'Changed let to const.' }, model: 'deepseek-v4.1-flash', provider: 'deepseek' });
  const result = await codeCorrectionService({ code: 'let x = 1;', language: 'javascript' });
  expect(result.correctedCode).toBe('const x = 1;'); expect(result.model).toBe('deepseek-v4.1-flash'); expect(cache.set).toHaveBeenCalledOnce();
 });
 it('propagates provider errors without caching', async () => {
  cache.get.mockResolvedValue(null); completeWithMetadata.mockRejectedValue(new Error('LLM_EMPTY_RESPONSE'));
  await expect(codeCorrectionService({ code: 'x', language: 'javascript' })).rejects.toThrow('LLM_EMPTY_RESPONSE');
  expect(cache.set).not.toHaveBeenCalled();
 });
});
