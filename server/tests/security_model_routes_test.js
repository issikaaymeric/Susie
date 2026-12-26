import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import { buildServer } from '../server.js';

describe('authenticated model API', () => {
  let app;
  const token = 'test-install-token';
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  beforeAll(async () => {
    vi.stubEnv('KNOWN_INSTALL_TOKEN_HASHES', hash);
    app = await buildServer();
  });
  afterAll(async () => { await app.close(); vi.unstubAllEnvs(); });
  it('rejects missing and unknown install tokens', async () => {
    const missing = await app.inject({ method: 'GET', url: '/v1/models' });
    const unknown = await app.inject({ method: 'GET', url: '/v1/models', headers: { authorization: 'Bearer not-registered' } });
    expect(missing.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
  });
  it('returns enabled model capability metadata for an authenticated install', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/models', headers: { authorization: 'Bearer ' + token } });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.map((model) => model.id)).toEqual(['kimi-k2.6','glm-5.1','glm-5.3','deepseek-v4.1-flash','qwen3.8-27b']);
  });
  it('rejects an unlisted model with HTTP 400', async () => {
    const response = await app.inject({
      method: 'POST', url: '/api/chatbot', headers: { authorization: 'Bearer ' + token },
      payload: { model: 'not-in-catalog', messages: [{ role: 'user', content: 'hello' }] },
    });
    expect(response.statusCode).toBe(400);
  });
});
