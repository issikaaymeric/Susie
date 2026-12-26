import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('../cache/valkey_client.js', () => ({ get: vi.fn(), set: vi.fn() }));
vi.mock('../providers/openai_compatible_client.js', () => ({ completeWithMetadata: vi.fn() }));
import * as cache from '../cache/valkey_client.js';
import { completeWithMetadata } from '../providers/openai_compatible_client.js';
import { codeBreakdownService } from '../services/code_breakdown_service.js';
describe('codeBreakdownService', () => {
 beforeEach(() => vi.clearAllMocks());
 it('returns cached result without calling the provider', async () => {
  const cached = { summary: 'cached summary', issues: [] }; cache.get.mockResolvedValue(cached);
  const result = await codeBreakdownService({ code: 'const x = 1;', language: 'javascript' });
  expect(result).toEqual(cached); expect(completeWithMetadata).not.toHaveBeenCalled();
 });
 it('validates and caches the selected model response', async () => {
  cache.get.mockResolvedValue(null);
  completeWithMetadata.mockResolvedValue({ result: { summary: 'Found one issue', issues: [{ line: 0, message: 'Unused variable', severity: 'warning' }] }, model: 'deepseek-v4.1-flash', provider: 'huggingface' });
  const result = await codeBreakdownService({ code: 'let x = 1;', language: 'javascript' });
  expect(result.issues).toHaveLength(1); expect(result.model).toBe('deepseek-v4.1-flash');
  expect(cache.set).toHaveBeenCalledWith('code-breakdown', 'javascript:let x = 1;', expect.objectContaining({ summary: 'Found one issue' }), undefined, 'huggingface', 'deepseek-v4.1-flash');
 });
 it('throws when the provider response fails schema validation', async () => {
  cache.get.mockResolvedValue(null); completeWithMetadata.mockResolvedValue({ result: { summary: 'Found one issue', issues: [{ line: 0, message: 'Unused variable', severity: 'fatal' }] }, model: 'deepseek-v4.1-flash', provider: 'huggingface' });
  await expect(codeBreakdownService({ code: 'x', language: 'javascript' })).rejects.toThrow();
 });
});
