import { Server } from 'socket.io';

const ACCESS_TOKEN_LIFETIME_MS = 10 * 60 * 1000;
const DEFAULT_LOCAL_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

export function createNotificationGateway({
  httpServer,
  auth,
  config,
  socketServer,
  clock = () => Date.now(),
}) {
  if (!httpServer || !auth) throw new TypeError('HTTP server and authentication are required.');
  const origins = new Set(
    config.CORS_ALLOWED_ORIGINS
      ? config.CORS_ALLOWED_ORIGINS.split(',').map((origin) => origin.trim())
      : config.NODE_ENV === 'production'
        ? []
        : DEFAULT_LOCAL_ORIGINS,
  );
  const io =
    socketServer ??
    new Server(httpServer, {
      cors: { origin: [...origins], methods: ['GET', 'POST'], credentials: false },
      allowRequest: (request, callback) => {
        const origin = request.headers.origin;
        callback(null, typeof origin === 'string' && origins.has(origin));
      },
    });
  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.accessToken;
    if (typeof token !== 'string' || token.length > 8192) return next(new Error('unauthorized'));
    try {
      const actor = await auth.authenticateAccessToken(token);
      socket.data.actor = actor;
      socket.data.accessToken = token;
      socket.data.expiresAt = clock() + ACCESS_TOKEN_LIFETIME_MS;
      return next();
    } catch {
      return next(new Error('unauthorized'));
    }
  });
  io.on('connection', (socket) => {
    const actor = socket.data.actor;
    if (!actor?.userId) return socket.disconnect(true);
    socket.join(`user:${actor.userId}`);
    const expiryTimer = setTimeout(
      () => socket.disconnect(true),
      Math.max(0, socket.data.expiresAt - clock()),
    );
    expiryTimer.unref?.();
    socket.once('disconnect', () => clearTimeout(expiryTimer));
  });
  return Object.freeze({
    io,
    async emitToUser(userId, notification) {
      const room = `user:${userId}`;
      const recipients = [...io.sockets.sockets.values()].filter((socket) =>
        socket.rooms.has(room),
      );
      await Promise.all(
        recipients.map(async (socket) => {
          try {
            const actor = await auth.authenticateAccessToken(socket.data.accessToken);
            if (String(actor.userId) !== String(userId)) return socket.disconnect(true);
            socket.emit('notification:new', {
              id: String(notification._id),
              type: notification.type,
              title: notification.title,
              taskId: String(notification.taskId),
              createdAt: notification.createdAt,
            });
          } catch {
            socket.disconnect(true);
          }
        }),
      );
    },
    close() {
      return new Promise((resolve) => io.close(resolve));
    },
  });
}
