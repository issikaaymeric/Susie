import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('../cache/valkey_client.js', () => ({ get: vi.fn(), set: vi.fn() }));
vi.mock('../providers/openai_compatible_client.js', () => ({ completeWithMetadata: vi.fn() }));
import * as cache from '../cache/valkey_client.js';
import { completeWithMetadata } from '../providers/openai_compatible_client.js';
import { autocompleteCodeService } from '../services/autocomplete_code_service.js';
describe('autocompleteCodeService', () => {
 beforeEach(() => vi.clearAllMocks());
 it('caches with model and provider isolation and a 60-second TTL', async () => {
  cache.get.mockResolvedValue(null);
  completeWithMetadata.mockResolvedValue({ result: { suggestion: 'return x + y;' }, model: 'deepseek-v4.1-flash', provider: 'huggingface' });
  await autocompleteCodeService({ codePrefix: 'function add(x, y) {', language: 'javascript' });
  expect(cache.get).toHaveBeenCalledWith('autocomplete', 'javascript:function add(x, y) {', 'huggingface', 'deepseek-v4.1-flash');
  expect(cache.set).toHaveBeenCalledWith('autocomplete', 'javascript:function add(x, y) {', expect.objectContaining({ suggestion: 'return x + y;' }), 60, 'huggingface', 'deepseek-v4.1-flash');
 });
 it('requests a smaller max token budget for autocomplete', async () => {
  cache.get.mockResolvedValue(null);
  completeWithMetadata.mockResolvedValue({ result: { suggestion: 'x' }, model: 'deepseek-v4.1-flash', provider: 'huggingface' });
  await autocompleteCodeService({ codePrefix: 'const x =', language: 'javascript' });
  expect(completeWithMetadata).toHaveBeenCalledWith(expect.anything(), { model: 'deepseek-v4.1-flash', maxTokens: 256 });
 });
});
