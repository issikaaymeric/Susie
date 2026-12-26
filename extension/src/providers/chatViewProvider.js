const vscode = require('vscode');

const VIEW_TYPE = 'susie.chatView';

class ChatViewProvider {
  /**
   * @param {vscode.Uri} extensionUri
   * @param {import('../client/apiClient').ApiClient} apiClient
   */
  constructor(extensionUri, apiClient) {
    this.extensionUri = extensionUri;
    this.apiClient = apiClient;
    /** @type {{ role: 'user' | 'assistant', content: string }[]} */
    this.history = [];
    this.isProcessing = false;
  }

  /**
   * @param {vscode.WebviewView} webviewView
   */
  resolveWebviewView(webviewView) {
    this.view = webviewView;
    webviewView.webview.options = { enableScripts: true, localResourceRoots: [this.extensionUri] };
    webviewView.webview.html = this.getHtml();

    webviewView.webview.onDidReceiveMessage(async (message) => {
      if (message.type === 'retry') {
        if (this.history[this.history.length - 1]?.role === 'user') await this.requestReply();
        return;
      }
      if (message.type !== 'userMessage' || this.isProcessing || typeof message.text !== 'string') return;

      const text = message.text.trim();
      if (!text) return;
      this.history.push({ role: 'user', content: text });
      this.postToWebview({ type: 'clearErrors' });
      this.postToWebview({ type: 'appendMessage', role: 'user', text });
      await this.requestReply();
    });
  }

  async requestReply() {
    if (this.isProcessing || !this.history.length) return;
    this.isProcessing = true;
    const controller = new AbortController();
    this.postToWebview({ type: 'clearErrors' });
    this.postToWebview({ type: 'setLoading', loading: true });
    try {
      const result = await this.apiClient.chat(this.history, controller.signal);
      this.history.push({ role: 'assistant', content: result.reply });
      this.postToWebview({ type: 'clearErrors' });
      this.postToWebview({ type: 'appendMessage', role: 'assistant', text: result.reply });
    } catch (err) {
      const text = err instanceof Error ? err.message : 'The chat request failed unexpectedly.';
      this.postToWebview({ type: 'appendMessage', role: 'error', text, retryable: true });
    } finally {
      this.isProcessing = false;
      this.postToWebview({ type: 'setLoading', loading: false });
    }
  }

  /**
   * @param {object} message
   */
  postToWebview(message) {
    this.view?.webview.postMessage(message);
  }

  getHtml() {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';" />
  <style>
    body { box-sizing: border-box; margin: 0; padding: 0; height: 100vh; overflow: hidden; color: var(--vscode-foreground); font-family: var(--vscode-font-family); }
    .chat { display: flex; flex-direction: column; height: 100%; }
    header { padding: 12px 14px; border-bottom: 1px solid var(--vscode-widget-border); }
    header strong { font-size: 14px; }
    header p { margin: 3px 0 0; color: var(--vscode-descriptionForeground); font-size: 11px; }
    #messages { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; padding: 12px; }
    #emptyState { margin: auto; max-width: 240px; text-align: center; color: var(--vscode-descriptionForeground); line-height: 1.5; }
    #emptyState strong { color: var(--vscode-foreground); font-size: 15px; }
    #emptyState p { font-size: 12px; }
    .msg { box-sizing: border-box; max-width: 92%; padding: 8px 10px; border-radius: 8px; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.45; }
    .user { align-self: flex-end; background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
    .assistant { align-self: flex-start; background: var(--vscode-editorWidget-background); border: 1px solid var(--vscode-widget-border); }
    .error { align-self: stretch; max-width: 100%; background: var(--vscode-inputValidation-errorBackground); border: 1px solid var(--vscode-inputValidation-errorBorder); color: var(--vscode-inputValidation-errorForeground); }
    .errorTitle { display: block; margin-bottom: 4px; font-weight: 600; }
    .retry { margin-top: 9px; padding: 4px 9px; color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); border: 1px solid var(--vscode-button-border, transparent); border-radius: 4px; cursor: pointer; }
    #loading { display: none; padding: 0 12px 8px; color: var(--vscode-descriptionForeground); font-size: 12px; }
    #inputRow { display: flex; gap: 6px; padding: 10px; border-top: 1px solid var(--vscode-widget-border); }
    #input { min-width: 0; flex: 1; padding: 7px 8px; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, var(--vscode-widget-border)); border-radius: 4px; }
    #send { padding: 6px 10px; color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: 0; border-radius: 4px; cursor: pointer; }
    #send:hover, .retry:hover { background: var(--vscode-button-hoverBackground); }
    button:disabled, input:disabled { opacity: 0.6; cursor: default; }
  </style>
</head>
<body>
  <div class="chat">
    <header><strong>Susie</strong><p>Ask a question about your code</p></header>
    <div id="messages" role="log" aria-live="polite">
      <div id="emptyState"><strong>How can I help?</strong><p>Ask about code, errors, or implementation ideas.</p></div>
    </div>
    <div id="loading" aria-live="polite">Susie is thinking…</div>
    <div id="inputRow">
      <input id="input" type="text" placeholder="Ask about your code..." aria-label="Message" />
      <button id="send" type="button" disabled>Send</button>
    </div>
  </div>
  <script>
    const vscode = acquireVsCodeApi();
    const messagesEl = document.getElementById('messages');
    const inputEl = document.getElementById('input');
    const sendEl = document.getElementById('send');
    const loadingEl = document.getElementById('loading');
    const emptyStateEl = document.getElementById('emptyState');

    sendEl.addEventListener('click', sendMessage);
    inputEl.addEventListener('keydown', (event) => { if (event.key === 'Enter') sendMessage(); });
    inputEl.addEventListener('input', updateSendState);

    function updateSendState() {
      sendEl.disabled = loadingEl.style.display === 'block' || !inputEl.value.trim();
    }

    function sendMessage() {
      const text = inputEl.value.trim();
      if (!text || sendEl.disabled) return;
      vscode.postMessage({ type: 'userMessage', text });
      inputEl.value = '';
      updateSendState();
    }

    window.addEventListener('message', (event) => {
      const message = event.data;
      if (message.type === 'appendMessage') {
        emptyStateEl.remove();
        const div = document.createElement('div');
        div.className = 'msg ' + message.role;
        if (message.role === 'error') {
          div.setAttribute('role', 'alert');
          const title = document.createElement('span');
          title.className = 'errorTitle';
          title.textContent = 'Could not get a reply';
          div.appendChild(title);
          const detail = document.createElement('div');
          detail.textContent = message.text;
          div.appendChild(detail);
          if (message.retryable) {
            const retry = document.createElement('button');
            retry.className = 'retry';
            retry.type = 'button';
            retry.textContent = 'Retry';
            retry.addEventListener('click', () => vscode.postMessage({ type: 'retry' }));
            div.appendChild(retry);
          }
        } else {
          div.textContent = message.text;
        }
        messagesEl.appendChild(div);
        div.scrollIntoView({ block: 'nearest' });
      } else if (message.type === 'clearErrors') {
        messagesEl.querySelectorAll('.error').forEach((error) => error.remove());
      } else if (message.type === 'setLoading') {
        loadingEl.style.display = message.loading ? 'block' : 'none';
        inputEl.disabled = message.loading;
        sendEl.disabled = message.loading || !inputEl.value.trim();
        messagesEl.querySelectorAll('.retry').forEach((button) => { button.disabled = message.loading; });
      }
    });
  </script>
</body>
</html>`;
  }
}

/**
 * @param {import('vscode').ExtensionContext} context
 * @param {import('../client/apiClient').ApiClient} apiClient
 * @returns {vscode.Disposable}
 */
function registerChatViewProvider(context, apiClient) {
  const provider = new ChatViewProvider(context.extensionUri, apiClient);
  return vscode.window.registerWebviewViewProvider(VIEW_TYPE, provider);
}

module.exports = { registerChatViewProvider, ChatViewProvider, VIEW_TYPE };
