const vscode = require('vscode');
const crypto = require('crypto');
const { registerDiagnosticsProvider } = require('./providers/diagnosticsProvider');
const { registerCodeActionProvider } = require('./providers/codeActionProvider');
const { registerChatViewProvider } = require('./providers/chatViewProvider');
const { ApiClient } = require('./client/apiClient');
const { getOrCreateInstallToken, TOKEN_KEY } = require('./auth/secretStorage');
const MODEL_IDS = ['kimi-k2.6', 'glm-5.1', 'glm-5.3', 'deepseek-v4.1-flash', 'qwen3.8-27b'];

async function activate(context) {
  const config = vscode.workspace.getConfiguration('susie');
  const baseUrl = config.get('serverUrl', 'https://susie-w9xo.onrender.com');
  const installToken = await getOrCreateInstallToken(context);
  const configuredDefault = config.get('defaultModel', 'deepseek-v4.1-flash');
  const selectedModel = context.workspaceState.get('selectedModel', configuredDefault);
  const taskModels = config.get('taskModels', {});
  const apiClient = new ApiClient({ baseUrl, installToken, defaultModel: selectedModel, taskModels });
  context.subscriptions.push(registerDiagnosticsProvider(context, apiClient), registerCodeActionProvider(context, apiClient), registerChatViewProvider(context, apiClient));

  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  status.command = 'susie.selectModel';
  status.tooltip = 'Select Susie AI model';
  status.text = '$(hubot) Susie: ' + selectedModel;
  status.show();
  context.subscriptions.push(status);

  const refreshStatus = async () => {
    try {
      const response = await apiClient.getModels();
      const selected = (response.data || []).find((m) => m.id === apiClient.defaultModel);
      status.text = '$(hubot) Susie: ' + (selected?.label || apiClient.defaultModel);
      status.tooltip = selected?.enabled ? 'Active model: ' + selected.label : 'Selected model is not enabled on the server';
    } catch {
      status.text = '$(hubot) Susie: Offline';
      status.tooltip = 'Could not retrieve enabled models from Susie server';
    }
  };
  await refreshStatus();

  context.subscriptions.push(vscode.commands.registerCommand('susie.selectModel', async () => {
    try {
      const response = await apiClient.getModels();
      const models = (response.data || []).filter((model) => MODEL_IDS.includes(model.id));
      const enabled = models.filter((model) => model.enabled);
      if (!enabled.length) { vscode.window.showWarningMessage('No AI models are configured on the Susie server yet.'); return; }
      const choice = await vscode.window.showQuickPick(enabled.map((model) => ({
        label: model.label, description: model.provider + ' · ' + model.tier, detail: 'Available', id: model.id, picked: model.id === apiClient.defaultModel,
      })), { placeHolder: 'Choose the model for this workspace' });
      if (!choice) return;
      apiClient.setDefaultModel(choice.id);
      await context.workspaceState.update('selectedModel', choice.id);
      status.text = '$(hubot) Susie: ' + choice.label;
      status.tooltip = 'Active model: ' + choice.label;
      vscode.window.showInformationMessage('Susie model set to ' + choice.label);
    } catch (err) { vscode.window.showErrorMessage('Unable to load models: ' + err.message); }
  }));

  const copyTokenHash = async (token) => {
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    await vscode.env.clipboard.writeText(hash);
  };
  context.subscriptions.push(vscode.commands.registerCommand('susie.copyInstallTokenHash', async () => {
    const token = await context.secrets.get(TOKEN_KEY);
    if (!token) { vscode.window.showErrorMessage('No install token is stored yet.'); return; }
    await copyTokenHash(token);
    vscode.window.showInformationMessage('Install-token SHA-256 hash copied. Add it to KNOWN_INSTALL_TOKEN_HASHES on the server.');
  }));
  context.subscriptions.push(vscode.commands.registerCommand('susie.rotateToken', async () => {
    const token = crypto.randomBytes(32).toString('hex');
    await context.secrets.store(TOKEN_KEY, token);
    apiClient.setInstallToken(token);
    await copyTokenHash(token);
    vscode.window.showInformationMessage('Install token rotated. Its SHA-256 hash was copied; register it on the server before making further requests.');
  }));
  console.log('[Susie] Extension activated.');
}
function deactivate() {}
module.exports = { activate, deactivate };
