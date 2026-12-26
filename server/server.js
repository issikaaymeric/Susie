import Fastify from 'fastify';
import websocketPlugin from '@fastify/websocket';
import { pathToFileURL } from 'url';
import { authMiddleware } from './middleware/auth_middleware.js';
import { listModels, resolveModel } from './providers/model_registry.js';
import { redis } from './cache/valkey_client.js';
import codeBreakdownRoute from './routes/code_breakdown_route.js';
import codeCorrectionRoute from './routes/code_correction_route.js';
import autocompleteRoute from './routes/autocomplete_route.js';
import chatbotRoute from './routes/chatbot_route.js';
import notifyUserRoute from './routes/notify_user_route.js';
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
export async function buildServer() {
  const fastify = Fastify({ logger: { level: process.env.LOG_LEVEL || 'info', redact: ['req.body', 'req.headers.authorization'] }, bodyLimit: 1024 * 1024 });
  await fastify.register(websocketPlugin);
  fastify.addHook('onRequest', authMiddleware);
  const localRateBuckets = new Map();
  fastify.addHook('preHandler', async (request, reply) => {
    if (request.method !== 'POST' || !request.url.startsWith('/api/')) return;
    const resolved = resolveModel(request.body?.model);
    const limit = Number(process.env['RATE_LIMIT_' + resolved.tier.toUpperCase() + '_PER_MINUTE']) || 60;
    const minute = Math.floor(Date.now() / 60000);
    const bucket = 'susie:ratelimit:' + request.installTokenHash + ':' + resolved.tier + ':' + minute;
    let count;
    if (redis) {
      count = await redis.incr(bucket);
      if (count === 1) await redis.expire(bucket, 65);
    } else {
      count = (localRateBuckets.get(bucket) || 0) + 1;
      localRateBuckets.set(bucket, count);
      if (localRateBuckets.size > 5000) localRateBuckets.clear();
    }
    if (count > limit) return reply.status(429).send({ error: 'RATE_LIMITED', message: 'Per-install model-tier request limit exceeded.' });
  });
  fastify.get('/v1/models', async () => ({ data: await listModels(), defaultModel: process.env.DEFAULT_MODEL || 'deepseek-v4.1-flash' }));
  fastify.get('/models', async () => ({ data: await listModels(), defaultModel: process.env.DEFAULT_MODEL || 'deepseek-v4.1-flash' }));
  await fastify.register(codeBreakdownRoute);
  await fastify.register(codeCorrectionRoute);
  await fastify.register(autocompleteRoute);
  await fastify.register(chatbotRoute);
  await fastify.register(notifyUserRoute);
  fastify.get('/', async () => ({ service: 'Susie API', status: 'online' }));
  fastify.get('/health', async () => ({ status: 'ok' }));
  return fastify;
}
async function start() {
  const fastify = await buildServer();
  try { await fastify.listen({ port: PORT, host: HOST }); }
  catch (err) { fastify.log.error({ code: err.code || 'SERVER_START_FAILED' }, 'server failed to start'); process.exit(1); }
}
function isMainModule() {
  if (!process.argv[1]) return false;
  return import.meta.url.toLowerCase() === pathToFileURL(process.argv[1]).href.toLowerCase();
}
if (isMainModule()) start();
