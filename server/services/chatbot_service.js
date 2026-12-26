import { completeWithMetadata } from '../providers/openai_compatible_client.js';
import { buildSystemPrompt } from '../prompts/base_prompt.js';
import { chatResponseSchema } from '../model/ai_response_model.js';
const CHAT_SYSTEM_PROMPT = buildSystemPrompt('a helpful coding assistant embedded in a VS Code extension', 'Answer the developer\'s question about their code clearly and concisely. If the question is ambiguous, ask a clarifying question instead of guessing.', '{ "reply": string }');
export async function chatbotService({ messages, model }) {
  const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user');
  if (!lastUserMessage) throw new Error('NO_USER_MESSAGE');
  const conversationContext = messages.map((m) => m.role.toUpperCase() + ': ' + m.content).join('\n');
  const completion = await completeWithMetadata({ system: CHAT_SYSTEM_PROMPT, user: conversationContext }, { model });
  return { ...chatResponseSchema.parse(completion.result), model: completion.model, provider: completion.provider };
}
