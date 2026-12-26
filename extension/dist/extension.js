var __getOwnPropNames = Object.getOwnPropertyNames;
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};

// src/security/secretScanner.js
var require_secretScanner = __commonJS({
  "src/security/secretScanner.js"(exports2, module2) {
    var SECRET_PATTERNS = [
      { name: "AWS Access Key", regex: /AKIA[0-9A-Z]{16}/g },
      { name: "AWS Secret Key", regex: /(?<![A-Za-z0-9/+=])[A-Za-z0-9/+=]{40}(?![A-Za-z0-9/+=])/g },
      { name: "Generic API Key", regex: /(?:api[_-]?key|apikey)["']?\s*[:=]\s*["']([A-Za-z0-9\-_]{16,})["']/gi },
      { name: "Private Key Block", regex: /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC )?PRIVATE KEY-----/g },
      { name: "Slack Token", regex: /xox[baprs]-[0-9A-Za-z-]{10,}/g },
      { name: "GitHub Token", regex: /gh[pousr]_[A-Za-z0-9]{36,}/g },
      { name: "JWT", regex: /eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g },
      { name: "Connection String", regex: /(?:mongodb|postgres|mysql|redis):\/\/[^\s"']+:[^\s"']+@[^\s"']+/gi }
    ];
    var SHANNON_ENTROPY_THRESHOLD = 4;
    var MIN_TOKEN_LENGTH = 20;
    function shannonEntropy(str) {
      const freq = /* @__PURE__ */ new Map();
      for (const char of str) {
        freq.set(char, (freq.get(char) || 0) + 1);
      }
      let entropy = 0;
      for (const count of freq.values()) {
        const p = count / str.length;
        entropy -= p * Math.log2(p);
      }
      return entropy;
    }
    function scanAndRedact(code) {
      let redactedCode = code;
      const findings = [];
      for (const { name, regex } of SECRET_PATTERNS) {
        const matches = redactedCode.match(regex);
        if (matches && matches.length > 0) {
          findings.push({ name, count: matches.length });
          redactedCode = redactedCode.replace(regex, "[REDACTED_SECRET]");
        }
      }
      const tokenCandidates = redactedCode.match(/[A-Za-z0-9+/_-]{20,}/g) || [];
      let entropyHits = 0;
      for (const token of tokenCandidates) {
        if (token.length >= MIN_TOKEN_LENGTH && shannonEntropy(token) >= SHANNON_ENTROPY_THRESHOLD) {
          redactedCode = redactedCode.replace(token, "[REDACTED_HIGH_ENTROPY]");
          entropyHits += 1;
        }
      }
      if (entropyHits > 0) {
        findings.push({ name: "High-entropy token", count: entropyHits });
      }
      return {
        redactedCode,
        findings,
        hasSecrets: findings.length > 0
      };
    }
    module2.exports = { scanAndRedact, SECRET_PATTERNS };
  }
});

// src/providers/diagnosticsProvider.js
var require_diagnosticsProvider = __commonJS({
  "src/providers/diagnosticsProvider.js"(exports2, module2) {
    var vscode2 = require("vscode");
    var { scanAndRedact } = require_secretScanner();
    var DEBOUNCE_MS = 400;
    var MAX_CODE_LENGTH = 5e4;
    function cancellationTokenToAbortSignal(token) {
      const controller = new AbortController();
      if (token.isCancellationRequested) {
        controller.abort();
      } else {
        token.onCancellationRequested(() => controller.abort());
      }
      return controller.signal;
    }
    function registerDiagnosticsProvider2(context, apiClient) {
      const diagnosticCollection = vscode2.languages.createDiagnosticCollection("susie");
      let debounceTimer;
      let activeCancellation;
      async function analyzeDocument(document) {
        if (document.getText().length === 0 || document.getText().length > MAX_CODE_LENGTH) {
          return;
        }
        activeCancellation?.cancel();
        activeCancellation = new vscode2.CancellationTokenSource();
        const signal = cancellationTokenToAbortSignal(activeCancellation.token);
        const { redactedCode, hasSecrets } = scanAndRedact(document.getText());
        if (hasSecrets) {
          vscode2.window.setStatusBarMessage("Susie Assistant: secrets redacted before analysis", 3e3);
        }
        try {
          const result = await apiClient.codeBreakdown(redactedCode, document.languageId, signal);
          if (activeCancellation.token.isCancellationRequested) {
            return;
          }
          applyDiagnostics(document, result);
        } catch (err) {
          if (err.name !== "AbortError") {
            console.error("[susie] diagnostics failed:", err.message);
          }
        }
      }
      function applyDiagnostics(document, result) {
        const severityMap = {
          error: vscode2.DiagnosticSeverity.Error,
          warning: vscode2.DiagnosticSeverity.Warning,
          info: vscode2.DiagnosticSeverity.Information
        };
        const diagnostics = (result.issues || []).map((issue) => {
          const line = document.lineAt(Math.min(issue.line, document.lineCount - 1));
          const range = new vscode2.Range(line.range.start, line.range.end);
          return new vscode2.Diagnostic(range, issue.message, severityMap[issue.severity] ?? vscode2.DiagnosticSeverity.Information);
        });
        diagnosticCollection.set(document.uri, diagnostics);
      }
      function scheduleAnalysis(document) {
        if (document.languageId === "plaintext" || document.uri.scheme !== "file") {
          return;
        }
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => analyzeDocument(document), DEBOUNCE_MS);
      }
      const changeSub = vscode2.workspace.onDidChangeTextDocument((event) => scheduleAnalysis(event.document));
      const openSub = vscode2.workspace.onDidOpenTextDocument((document) => scheduleAnalysis(document));
      const closeSub = vscode2.workspace.onDidCloseTextDocument((document) => diagnosticCollection.delete(document.uri));
      return new vscode2.Disposable(() => {
        clearTimeout(debounceTimer);
        activeCancellation?.cancel();
        diagnosticCollection.dispose();
        changeSub.dispose();
        openSub.dispose();
        closeSub.dispose();
      });
    }
    module2.exports = { registerDiagnosticsProvider: registerDiagnosticsProvider2, cancellationTokenToAbortSignal };
  }
});

// src/providers/codeActionProvider.js
var require_codeActionProvider = __commonJS({
  "src/providers/codeActionProvider.js"(exports2, module2) {
    var vscode2 = require("vscode");
    var { scanAndRedact } = require_secretScanner();
    var { cancellationTokenToAbortSignal } = require_diagnosticsProvider();
    var CodeCorrectionActionProvider = class {
      /**
       * @param {import('../client/apiClient').ApiClient} apiClient
       */
      constructor(apiClient) {
        this.apiClient = apiClient;
      }
      /**
       * @param {vscode.TextDocument} document
       * @param {vscode.Range} range
       * @param {vscode.CodeActionContext} context
       * @returns {vscode.CodeAction[]}
       */
      provideCodeActions(document, range, context) {
        const actions = [];
        if (context.diagnostics.some((d) => d.source === "susie" || true)) {
          const fixAction = new vscode2.CodeAction("Fix with Susie Assistant", vscode2.CodeActionKind.QuickFix);
          fixAction.command = {
            command: "susie.applyCorrection",
            title: "Fix with Susie Assistant",
            arguments: [document, range]
          };
          actions.push(fixAction);
        }
        return actions;
      }
    };
    function registerCodeActionProvider2(context, apiClient) {
      const provider = vscode2.languages.registerCodeActionsProvider(
        { scheme: "file" },
        new CodeCorrectionActionProvider(apiClient),
        { providedCodeActionKinds: [vscode2.CodeActionKind.QuickFix] }
      );
      const commandDisposable = vscode2.commands.registerCommand(
        "susie.applyCorrection",
        /**
         * @param {vscode.TextDocument} document
         * @param {vscode.Range} range
         */
        async (document, range) => {
          const editor = vscode2.window.visibleTextEditors.find((e) => e.document.uri.toString() === document.uri.toString());
          if (!editor) return;
          let effectiveRange = range;
          if (range.isEmpty) {
            effectiveRange = document.lineAt(range.start.line).range;
          }
          const originalText = document.getText(effectiveRange);
          if (!originalText.trim()) {
            vscode2.window.showWarningMessage(
              "Nothing to correct \u2014 select some code or place your cursor on a non-empty line."
            );
            return;
          }
          const cancellationSource = new vscode2.CancellationTokenSource();
          const signal = cancellationTokenToAbortSignal(cancellationSource.token);
          const { redactedCode, hasSecrets } = scanAndRedact(originalText);
          if (!redactedCode || !redactedCode.trim()) {
            vscode2.window.showWarningMessage("Nothing left to send after redacting secrets from this selection.");
            cancellationSource.cancel();
            return;
          }
          if (hasSecrets) {
            const proceed = await vscode2.window.showWarningMessage(
              "Detected potential secrets in this selection. They have been redacted before sending. Continue?",
              "Continue",
              "Cancel"
            );
            if (proceed !== "Continue") {
              cancellationSource.cancel();
              return;
            }
          }
          try {
            const result = await vscode2.window.withProgress(
              { location: vscode2.ProgressLocation.Notification, title: "Requesting correction from Susie...", cancellable: true },
              async (_progress, progressToken) => {
                progressToken.onCancellationRequested(() => cancellationSource.cancel());
                return apiClient.codeCorrection(redactedCode, document.languageId, signal);
              }
            );
            await editor.edit((editBuilder) => {
              editBuilder.replace(effectiveRange, result.correctedCode);
            });
          } catch (err) {
            if (err.name !== "AbortError") {
              vscode2.window.showErrorMessage(`Correction failed: ${err.message}`);
            }
          }
        }
      );
      return new vscode2.Disposable(() => {
        provider.dispose();
        commandDisposable.dispose();
      });
    }
    module2.exports = { registerCodeActionProvider: registerCodeActionProvider2, CodeCorrectionActionProvider };
  }
});

// src/providers/chatViewProvider.js
var require_chatViewProvider = __commonJS({
  "src/providers/chatViewProvider.js"(exports2, module2) {
    var vscode2 = require("vscode");
    var VIEW_TYPE = "susie.chatView";
    var ChatViewProvider = class {
      /**
       * @param {vscode.Uri} extensionUri
       * @param {import('../client/apiClient').ApiClient} apiClient
       */
      constructor(extensionUri, apiClient) {
        this.extensionUri = extensionUri;
        this.apiClient = apiClient;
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
          if (message.type === "retry") {
            if (this.history[this.history.length - 1]?.role === "user") await this.requestReply();
            return;
          }
          if (message.type !== "userMessage" || this.isProcessing || typeof message.text !== "string") return;
          const text = message.text.trim();
          if (!text) return;
          this.history.push({ role: "user", content: text });
          this.postToWebview({ type: "clearErrors" });
          this.postToWebview({ type: "appendMessage", role: "user", text });
          await this.requestReply();
        });
      }
      async requestReply() {
        if (this.isProcessing || !this.history.length) return;
        this.isProcessing = true;
        const controller = new AbortController();
        this.postToWebview({ type: "clearErrors" });
        this.postToWebview({ type: "setLoading", loading: true });
        try {
          const result = await this.apiClient.chat(this.history, controller.signal);
          this.history.push({ role: "assistant", content: result.reply });
          this.postToWebview({ type: "clearErrors" });
          this.postToWebview({ type: "appendMessage", role: "assistant", text: result.reply });
        } catch (err) {
          const text = err instanceof Error ? err.message : "The chat request failed unexpectedly.";
          this.postToWebview({ type: "appendMessage", role: "error", text, retryable: true });
        } finally {
          this.isProcessing = false;
          this.postToWebview({ type: "setLoading", loading: false });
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
    <div id="loading" aria-live="polite">Susie is thinking\u2026</div>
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
    };
    function registerChatViewProvider2(context, apiClient) {
      const provider = new ChatViewProvider(context.extensionUri, apiClient);
      return vscode2.window.registerWebviewViewProvider(VIEW_TYPE, provider);
    }
    module2.exports = { registerChatViewProvider: registerChatViewProvider2, ChatViewProvider, VIEW_TYPE };
  }
});

// src/client/apiClient.js
var require_apiClient = __commonJS({
  "src/client/apiClient.js"(exports2, module2) {
    var ApiClient2 = class {
      constructor({ baseUrl, installToken, defaultModel = "deepseek-v4.1-flash", taskModels = {}, timeoutMs = 45e3, maxRetries = 2 }) {
        this.baseUrl = baseUrl.replace(/\/+$/, "");
        this.installToken = installToken;
        this.defaultModel = defaultModel;
        this.taskModels = taskModels;
        this.timeoutMs = timeoutMs;
        this.maxRetries = maxRetries;
      }
      setInstallToken(token) {
        this.installToken = token;
      }
      setDefaultModel(model) {
        this.defaultModel = model;
      }
      modelFor(action) {
        return this.taskModels[action] || this.defaultModel;
      }
      parseErrorBody(status, rawBody) {
        let parsed;
        try {
          parsed = JSON.parse(rawBody);
        } catch {
          parsed = null;
        }
        const message = parsed?.message || (parsed?.error === "AI_PROVIDER_ERROR" ? "The AI service could not complete this request (HTTP " + status + '). Check the Render logs for the "chatbot failed" entry, then retry.' : parsed?.error === "PROVIDER_NOT_CONFIGURED" ? "The selected AI model is not configured on the server." : parsed?.error === "MODEL_NOT_ALLOWED" ? "The selected AI model is not allowed." : "Backend error " + status);
        const err = new Error(message);
        err.code = parsed?.code || parsed?.error;
        err.status = status;
        return err;
      }
      async getModels() {
        const response = await fetch(this.baseUrl + "/v1/models", { headers: { Authorization: "Bearer " + this.installToken } });
        if (!response.ok) throw this.parseErrorBody(response.status, await response.text().catch(() => ""));
        return response.json();
      }
      async post(path, body, externalSignal) {
        let lastError;
        for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
          if (externalSignal?.aborted) throw new Error("Cancelled by caller");
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(new Error("Request timed out")), this.timeoutMs);
          const onExternalAbort = () => controller.abort(new Error("Cancelled by caller"));
          externalSignal?.addEventListener("abort", onExternalAbort);
          try {
            const response = await fetch(this.baseUrl + path, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: "Bearer " + this.installToken },
              body: JSON.stringify(body),
              signal: controller.signal
            });
            if (!response.ok) {
              const err = this.parseErrorBody(response.status, await response.text().catch(() => ""));
              if ([502, 503, 504].includes(response.status) && attempt < this.maxRetries) {
                lastError = err;
                await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
                continue;
              }
              throw err;
            }
            return await response.json();
          } catch (err) {
            if (err.name === "AbortError" || externalSignal?.aborted) throw err;
            if (attempt >= this.maxRetries) throw err;
            lastError = err;
          } finally {
            clearTimeout(timeout);
            externalSignal?.removeEventListener("abort", onExternalAbort);
          }
        }
        throw lastError;
      }
      codeBreakdown(code, language, signal) {
        return this.post("/api/code-breakdown", { code, language, model: this.modelFor("codeBreakdown") }, signal);
      }
      codeCorrection(code, language, signal) {
        return this.post("/api/code-correction", { code, language, model: this.modelFor("codeCorrection") }, signal);
      }
      autocomplete(codePrefix, language, signal) {
        return this.post("/api/autocomplete", { codePrefix, language, model: this.modelFor("autocomplete") }, signal);
      }
      chat(messages, signal) {
        return this.post("/api/chatbot", { messages, model: this.modelFor("chat") }, signal);
      }
    };
    module2.exports = { ApiClient: ApiClient2 };
  }
});

// src/auth/secretStorage.js
var require_secretStorage = __commonJS({
  "src/auth/secretStorage.js"(exports2, module2) {
    var crypto2 = require("crypto");
    var TOKEN_KEY2 = "susie.installToken";
    async function getOrCreateInstallToken2(context) {
      const existing = await context.secrets.get(TOKEN_KEY2);
      if (existing) return existing;
      const token = crypto2.randomBytes(32).toString("hex");
      await context.secrets.store(TOKEN_KEY2, token);
      return token;
    }
    module2.exports = { getOrCreateInstallToken: getOrCreateInstallToken2, TOKEN_KEY: TOKEN_KEY2 };
  }
});

// src/extension.js
var vscode = require("vscode");
var crypto = require("crypto");
var { registerDiagnosticsProvider } = require_diagnosticsProvider();
var { registerCodeActionProvider } = require_codeActionProvider();
var { registerChatViewProvider } = require_chatViewProvider();
var { ApiClient } = require_apiClient();
var { getOrCreateInstallToken, TOKEN_KEY } = require_secretStorage();
var MODEL_IDS = ["kimi-k2.6", "glm-5.1", "glm-5.3", "deepseek-v4.1-flash", "qwen3.8-27b"];
async function activate(context) {
  const config = vscode.workspace.getConfiguration("susie");
  const baseUrl = config.get("serverUrl", "https://susie-w9xo.onrender.com");
  const installToken = await getOrCreateInstallToken(context);
  const configuredDefault = config.get("defaultModel", "deepseek-v4.1-flash");
  const selectedModel = context.workspaceState.get("selectedModel", configuredDefault);
  const taskModels = config.get("taskModels", {});
  const apiClient = new ApiClient({ baseUrl, installToken, defaultModel: selectedModel, taskModels });
  context.subscriptions.push(registerDiagnosticsProvider(context, apiClient), registerCodeActionProvider(context, apiClient), registerChatViewProvider(context, apiClient));
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  status.command = "susie.selectModel";
  status.tooltip = "Select Susie AI model";
  status.text = "$(hubot) Susie: " + selectedModel;
  status.show();
  context.subscriptions.push(status);
  const refreshStatus = async () => {
    try {
      const response = await apiClient.getModels();
      const selected = (response.data || []).find((m) => m.id === apiClient.defaultModel);
      status.text = "$(hubot) Susie: " + (selected?.label || apiClient.defaultModel);
      status.tooltip = selected?.enabled ? "Active model: " + selected.label : "Selected model is not enabled on the server";
    } catch {
      status.text = "$(hubot) Susie: Offline";
      status.tooltip = "Could not retrieve enabled models from Susie server";
    }
  };
  await refreshStatus();
  context.subscriptions.push(vscode.commands.registerCommand("susie.selectModel", async () => {
    try {
      const response = await apiClient.getModels();
      const models = (response.data || []).filter((model) => MODEL_IDS.includes(model.id));
      const enabled = models.filter((model) => model.enabled);
      if (!enabled.length) {
        vscode.window.showWarningMessage("No AI models are configured on the Susie server yet.");
        return;
      }
      const choice = await vscode.window.showQuickPick(enabled.map((model) => ({
        label: model.label,
        description: model.provider + " \xB7 " + model.tier,
        detail: "Available",
        id: model.id,
        picked: model.id === apiClient.defaultModel
      })), { placeHolder: "Choose the model for this workspace" });
      if (!choice) return;
      apiClient.setDefaultModel(choice.id);
      await context.workspaceState.update("selectedModel", choice.id);
      status.text = "$(hubot) Susie: " + choice.label;
      status.tooltip = "Active model: " + choice.label;
      vscode.window.showInformationMessage("Susie model set to " + choice.label);
    } catch (err) {
      vscode.window.showErrorMessage("Unable to load models: " + err.message);
    }
  }));
  const copyTokenHash = async (token) => {
    const hash = crypto.createHash("sha256").update(token).digest("hex");
    await vscode.env.clipboard.writeText(hash);
  };
  context.subscriptions.push(vscode.commands.registerCommand("susie.copyInstallTokenHash", async () => {
    const token = await context.secrets.get(TOKEN_KEY);
    if (!token) {
      vscode.window.showErrorMessage("No install token is stored yet.");
      return;
    }
    await copyTokenHash(token);
    vscode.window.showInformationMessage("Install-token SHA-256 hash copied. Add it to KNOWN_INSTALL_TOKEN_HASHES on the server.");
  }));
  context.subscriptions.push(vscode.commands.registerCommand("susie.rotateToken", async () => {
    const token = crypto.randomBytes(32).toString("hex");
    await context.secrets.store(TOKEN_KEY, token);
    apiClient.setInstallToken(token);
    await copyTokenHash(token);
    vscode.window.showInformationMessage("Install token rotated. Its SHA-256 hash was copied; register it on the server before making further requests.");
  }));
  console.log("[Susie] Extension activated.");
}
function deactivate() {
}
module.exports = { activate, deactivate };
