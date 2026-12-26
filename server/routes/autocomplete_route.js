import { autocompleteCodeService } from '../services/autocomplete_code_service.js';
const bodySchema = { type: 'object', required: ['codePrefix', 'language'], additionalProperties: false, properties: { codePrefix: { type: 'string', minLength: 1, maxLength: 50000 }, language: { type: 'string', minLength: 1, maxLength: 50 }, model: { type: 'string', enum: ['kimi-k2.6','glm-5.1','glm-5.3','deepseek-v4.1-flash','qwen3.8-27b'] } } };
export default async function autocompleteRoute(fastify) {
  fastify.post('/api/autocomplete', { schema: { body: bodySchema } }, async (request, reply) => {
    try { return reply.send(await autocompleteCodeService(request.body)); }
    catch (err) { if (err.statusCode === 400) return reply.status(400).send({ error: 'MODEL_NOT_ALLOWED' }); if (err.statusCode === 503) return reply.status(503).send({ error: err.code || 'PROVIDER_NOT_CONFIGURED', message: err.message }); request.log.error({ code: err.code || 'AI_PROVIDER_ERROR' }, 'autocomplete failed'); return reply.status(502).send({ error: 'AI_PROVIDER_ERROR' }); }
  });
}
