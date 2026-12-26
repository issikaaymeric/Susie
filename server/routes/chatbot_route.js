import { chatbotService } from '../services/chatbot_service.js';
const bodySchema = { type: 'object', required: ['messages'], additionalProperties: false, properties: { messages: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'object', required: ['role', 'content'], properties: { role: { type: 'string', enum: ['user', 'assistant'] }, content: { type: 'string', minLength: 1, maxLength: 50000 } } } }, model: { type: 'string', enum: ['kimi-k2.6','glm-5.1','glm-5.3','deepseek-v4.1-flash','qwen3.8-27b'] } } };
export default async function chatbotRoute(fastify) {
  fastify.post('/api/chatbot', { schema: { body: bodySchema } }, async (request, reply) => {
    try { return reply.send(await chatbotService(request.body)); }
    catch (err) { if (err.statusCode === 400) return reply.status(400).send({ error: 'MODEL_NOT_ALLOWED' }); if (err.statusCode === 503) return reply.status(503).send({ error: err.code || 'PROVIDER_NOT_CONFIGURED', message: err.message }); request.log.error({ code: err.code || 'AI_PROVIDER_ERROR', errorType: err.name, upstreamStatus: err.upstreamStatus, model: request.body.model || process.env.DEFAULT_MODEL }, 'chatbot failed'); return reply.status(502).send({ error: 'AI_PROVIDER_ERROR' }); }
  });
}