const crypto = require('crypto');
const TOKEN_KEY = 'susie.installToken';
/** Gets or creates a random per-install token in VS Code SecretStorage. The provider API keys remain on the server. */
async function getOrCreateInstallToken(context) {
  const existing = await context.secrets.get(TOKEN_KEY);
  if (existing) return existing;
  const token = crypto.randomBytes(32).toString('hex');
  await context.secrets.store(TOKEN_KEY, token);
  return token;
}
module.exports = { getOrCreateInstallToken, TOKEN_KEY };
