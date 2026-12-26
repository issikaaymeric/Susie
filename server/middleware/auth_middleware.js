import crypto from 'crypto';
const BEARER_PREFIX = 'Bearer ';
export function getInstallTokenHashFromRequest(request) {
  const authorization = request.headers?.authorization;
  if (typeof authorization !== 'string' || !authorization.startsWith(BEARER_PREFIX)) return null;
  const token = authorization.slice(BEARER_PREFIX.length).trim();
  return token ? crypto.createHash('sha256').update(token).digest('hex') : null;
}
export function isKnownInstallTokenHash(hash) {
  if (!hash) return false;
  const allowed = (process.env.KNOWN_INSTALL_TOKEN_HASHES || '').split(',').map((v) => v.trim().toLowerCase()).filter(Boolean);
  return allowed.includes(hash.toLowerCase());
}
export async function authMiddleware(request, reply) {
  const path = request.url.split('?')[0];
  if ((request.method === 'GET' || request.method === 'HEAD') && (path === '/' || path === '/health')) return;
  const hash = getInstallTokenHashFromRequest(request);
  if (!hash || !isKnownInstallTokenHash(hash)) {
    reply.status(401).send({ error: 'UNAUTHORIZED', message: 'Install token is not registered.' });
    return;
  }
  request.installTokenHash = hash;
}
