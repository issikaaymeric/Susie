import { subscribeToUserNotifications } from '../services/notify_user_service.js';
import { getInstallTokenHashFromRequest, isKnownInstallTokenHash } from '../middleware/auth_middleware.js';
export default async function notifyUserRoute(fastify) {
  fastify.get('/api/notify-user', { websocket: true }, async (connection, request) => {
    const installTokenHash = getInstallTokenHashFromRequest(request);
    if (!installTokenHash || !isKnownInstallTokenHash(installTokenHash)) { connection.socket.close(1008, 'Unauthorized'); return; }
    const unsubscribe = await subscribeToUserNotifications(installTokenHash, (event) => {
      try { connection.socket.send(JSON.stringify(event)); }
      catch { request.log.error({ code: 'WEBSOCKET_SEND_FAILED' }, 'failed to send websocket message'); }
    });
    connection.socket.on('close', () => unsubscribe().catch(() => request.log.warn('websocket unsubscribe failed')));
  });
}