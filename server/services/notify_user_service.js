import { redis } from '../cache/valkey_client.js';
const CHANNEL_PREFIX = 'susie:notify';
export async function notifyUserService(installTokenHash, event) {
  if (!redis) return;
  await redis.publish(CHANNEL_PREFIX + ':' + installTokenHash, JSON.stringify({ ...event, timestamp: Date.now() }));
}
export async function subscribeToUserNotifications(installTokenHash, onMessage) {
  if (!redis) return async () => {};
  const subscriber = redis.duplicate();
  const channel = CHANNEL_PREFIX + ':' + installTokenHash;
  await subscriber.subscribe(channel);
  subscriber.on('message', (receivedChannel, payload) => {
    if (receivedChannel !== channel) return;
    try { onMessage(JSON.parse(payload)); } catch { console.error('[notify-user] invalid event payload'); }
  });
  return async () => { await subscriber.unsubscribe(channel); subscriber.disconnect(); };
}