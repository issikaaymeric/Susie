class ApiClient {
  constructor({ baseUrl, installToken, defaultModel = 'deepseek-v4.1-flash', taskModels = {}, timeoutMs = 45000, maxRetries = 2 }) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.installToken = installToken;
    this.defaultModel = defaultModel;
    this.taskModels = taskModels;
    this.timeoutMs = timeoutMs;
    this.maxRetries = maxRetries;
  }
  setInstallToken(token) { this.installToken = token; }
  setDefaultModel(model) { this.defaultModel = model; }
  modelFor(action) { return this.taskModels[action] || this.defaultModel; }
  parseErrorBody(status, rawBody) {
    let parsed; try { parsed = JSON.parse(rawBody); } catch { parsed = null; }
    const message = parsed?.message || (
      parsed?.error === 'AI_PROVIDER_ERROR'
        ? 'The AI service could not complete this request (HTTP ' + status + '). Check the Render logs for the "chatbot failed" entry, then retry.'
        : parsed?.error === 'PROVIDER_NOT_CONFIGURED'
          ? 'The selected AI model is not configured on the server.'
          : parsed?.error === 'MODEL_NOT_ALLOWED'
            ? 'The selected AI model is not allowed.'
            : 'Backend error ' + status
    );
    const err = new Error(message);
    err.code = parsed?.code || parsed?.error; err.status = status; return err;
  }
  async getModels() {
    const response = await fetch(this.baseUrl + '/v1/models', { headers: { Authorization: 'Bearer ' + this.installToken } });
    if (!response.ok) throw this.parseErrorBody(response.status, await response.text().catch(() => ''));
    return response.json();
  }
  async post(path, body, externalSignal) {
    let lastError;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      if (externalSignal?.aborted) throw new Error('Cancelled by caller');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(new Error('Request timed out')), this.timeoutMs);
      const onExternalAbort = () => controller.abort(new Error('Cancelled by caller'));
      externalSignal?.addEventListener('abort', onExternalAbort);
      try {
        const response = await fetch(this.baseUrl + path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + this.installToken },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (!response.ok) {
          const err = this.parseErrorBody(response.status, await response.text().catch(() => ''));
          if ([502,503,504].includes(response.status) && attempt < this.maxRetries) {
            lastError = err; await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt)); continue;
          }
          throw err;
        }
        return await response.json();
      } catch (err) {
        if (err.name === 'AbortError' || externalSignal?.aborted) throw err;
        if (attempt >= this.maxRetries) throw err;
        lastError = err;
      } finally {
        clearTimeout(timeout); externalSignal?.removeEventListener('abort', onExternalAbort);
      }
    }
    throw lastError;
  }
  codeBreakdown(code, language, signal) { return this.post('/api/code-breakdown', { code, language, model: this.modelFor('codeBreakdown') }, signal); }
  codeCorrection(code, language, signal) { return this.post('/api/code-correction', { code, language, model: this.modelFor('codeCorrection') }, signal); }
  autocomplete(codePrefix, language, signal) { return this.post('/api/autocomplete', { codePrefix, language, model: this.modelFor('autocomplete') }, signal); }
  chat(messages, signal) { return this.post('/api/chatbot', { messages, model: this.modelFor('chat') }, signal); }
}
module.exports = { ApiClient };
