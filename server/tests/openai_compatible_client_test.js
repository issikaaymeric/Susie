import { describe, it, expect, vi, afterEach } from 'vitest';
import { completeWithMetadata } from '../providers/openai_compatible_client.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Hugging Face inference adapter', () => {
  it('discovers the model and sends an authenticated chat completion request', async () => {
    const token = 'hf-mock-success-token';

    vi.stubEnv('HF_TOKEN', token);

    const mockFetch = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [{ id: 'deepseek-ai/DeepSeek-V4.1-Flash' }],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          choices: [{
            message: {
              content: '{"answer":"SUSIE_HF_MOCK_OK"}',
            },
          }],
        }),
      });

    vi.stubGlobal('fetch', mockFetch);

    const result = await completeWithMetadata(
      {
        system: 'You are a helpful assistant.',
        user: 'Test request.',
      },
      {
        model: 'deepseek-v4.1-flash',
        maxTokens: 64,
      },
    );

    expect(mockFetch).toHaveBeenCalledTimes(2);

    // First request: model discovery.
    expect(mockFetch.mock.calls[0][0]).toBe(
      'https://router.huggingface.co/v1/models',
    );
    expect(mockFetch.mock.calls[0][1].headers.Authorization)
      .toBe(`Bearer ${token}`);

    // Second request: inference.
    const [url, options] = mockFetch.mock.calls[1];

    expect(url).toBe(
      'https://router.huggingface.co/v1/chat/completions',
    );
    expect(options.method).toBe('POST');
    expect(options.headers.Authorization).toBe(`Bearer ${token}`);

    const payload = JSON.parse(options.body);

    expect(payload.model).toBe('deepseek-ai/DeepSeek-V4.1-Flash');
    expect(payload.max_tokens).toBe(64);
    expect(payload.messages).toHaveLength(2);
    expect(payload.response_format).toEqual({ type: 'json_object' });

    expect(result).toEqual({
      result: { answer: 'SUSIE_HF_MOCK_OK' },
      model: 'deepseek-v4.1-flash',
      provider: 'huggingface',
    });

    expect(JSON.stringify(result)).not.toContain(token);
  });

  it('does not call inference when model discovery says the model is unavailable', async () => {
    vi.stubEnv('HF_TOKEN', 'hf-mock-unavailable-token');

    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        data: [{ id: 'some-other-model' }],
      }),
    });

    vi.stubGlobal('fetch', mockFetch);

    await expect(
      completeWithMetadata(
        { system: 'Test', user: 'Test' },
        { model: 'deepseek-v4.1-flash' },
      ),
    ).rejects.toMatchObject({
      code: 'MODEL_NOT_AVAILABLE',
      statusCode: 503,
    });

    // Only model discovery should have been called.
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('maps upstream HTTP 429 to a backend 503 error', async () => {
    vi.stubEnv('HF_TOKEN', 'hf-mock-rate-limit-token');

    const mockFetch = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [{ id: 'deepseek-ai/DeepSeek-V4.1-Flash' }],
        }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
      });

    vi.stubGlobal('fetch', mockFetch);

    await expect(
      completeWithMetadata(
        { system: 'Test', user: 'Test' },
        { model: 'deepseek-v4.1-flash' },
      ),
    ).rejects.toMatchObject({
      message: 'LLM_UPSTREAM_HTTP_429',
      code: 'LLM_UPSTREAM_HTTP_ERROR',
      upstreamStatus: 429,
      statusCode: 503,
    });

    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
});
