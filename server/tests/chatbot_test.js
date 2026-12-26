import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('../providers/openai_compatible_client.js', () => ({ completeWithMetadata: vi.fn() }));
import { completeWithMetadata } from '../providers/openai_compatible_client.js';
import { chatbotService } from '../services/chatbot_service.js';
describe('chatbotService', () => {
 beforeEach(() => vi.clearAllMocks());
 it('returns the assistant reply and resolved model', async () => {
  completeWithMetadata.mockResolvedValue({ result: { reply: 'This function sorts the array in place.' }, model: 'deepseek-v4.1-flash', provider: 'deepseek' });
  const result = await chatbotService({ messages: [{ role: 'user', content: 'What does this function do?' }] });
  expect(result.reply).toBe('This function sorts the array in place.'); expect(result.model).toBe('deepseek-v4.1-flash');
 });
 it('rejects a conversation with no user message', async () => {
  await expect(chatbotService({ messages: [{ role: 'assistant', content: 'Hello!' }] })).rejects.toThrow('NO_USER_MESSAGE');
  expect(completeWithMetadata).not.toHaveBeenCalled();
 });
 it('does not cache — provider is called on every request with identical input', async () => {
  completeWithMetadata.mockResolvedValue({ result: { reply: 'ok' }, model: 'deepseek-v4.1-flash', provider: 'deepseek' });
  const messages = [{ role: 'user', content: 'Hi' }];
  await chatbotService({ messages }); await chatbotService({ messages });
  expect(completeWithMetadata).toHaveBeenCalledTimes(2);
 });
});
