import crypto from 'crypto';
import { Redis } from 'ioredis';
const DEFAULT_TTL_SECONDS = 60 * 30;
export const redis = process.env.VALKEY_URL ? new Redis(process.env.VALKEY_URL, { maxRetriesPerRequest: 2, lazyConnect: false }) : null;
if (redis) { redis.on('error', (err) => console.error('[valkey] connection error:', err.message)); console.log('[valkey] Cache enabled'); }
else console.log('[valkey] No VALKEY_URL provided. Running without cache.');
/** Provider and canonical model are part of the hashed namespace to prevent cross-model cache collisions. */
export function buildCacheKey(namespace, content, provider = 'default', model = 'default') {
  const hash = crypto.createHash('sha256').update(content).digest('hex');
  return 'susie:' + namespace + ':' + provider + ':' + model + ':' + hash;
}
export async function get(namespace, content, provider, model) {
  if (!redis) return null;
  try { const raw = await redis.get(buildCacheKey(namespace, content, provider, model)); return raw ? JSON.parse(raw) : null; }
  catch (err) { console.error('[valkey] get failed:', err.message); return null; }
}
export async function set(namespace, content, value, ttlSeconds = DEFAULT_TTL_SECONDS, provider, model) {
  if (!redis) return;
  try { await redis.set(buildCacheKey(namespace, content, provider, model), JSON.stringify(value), 'EX', ttlSeconds); }
  catch (err) { console.error('[valkey] set failed:', err.message); }
}
