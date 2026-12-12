import { createServer } from 'node:http';
import { env } from '../config/env.js';
import { createApp } from './createApp.js';
import { database } from '../infrastructure/database/connection.js';
import { logger } from '../infrastructure/logging/logger.js';
import { createNotificationGateway } from '../transport/socket/notificationGateway.js';

export async function startServer({
  app = createApp(),
  databaseAdapter = database,
  appLogger = logger,
  host = env.API_HOST,
  port = env.API_PORT,
} = {}) {
  const server = createServer(app);
  const productionServices = databaseAdapter === database;
  const notificationGateway =
    productionServices && app.locals.authRuntime
      ? createNotificationGateway({
          httpServer: server,
          auth: app.locals.authRuntime.auth,
          config: app.locals.config,
        })
      : null;
  app.locals.emitNotification = notificationGateway?.emitToUser;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  appLogger.info({ host, port: server.address().port }, 'API listening');

  const databaseConnection = databaseAdapter.connect().then(
    () => {
      appLogger.info('MongoDB connected');
      if (productionServices && app.locals.tasksRuntime) {
        const sweep = () =>
          app.locals.tasksRuntime
            .runReminderSweep({
              emitNotification: notificationGateway?.emitToUser,
            })
            .catch((error) =>
              appLogger.error(
                { errorName: typeof error?.name === 'string' ? error.name : 'Error' },
                'Task reminder sweep failed',
              ),
            );
        void sweep();
        const timer = setInterval(sweep, 30_000);
        timer.unref?.();
        app.locals.maintenanceTimer = timer;
      }
      if (productionServices && app.locals.privacyRuntime) {
        const sweepRetention = () =>
          app.locals.privacyRuntime
            .runRetentionSweep()
            .catch((error) =>
              appLogger.error(
                { errorName: typeof error?.name === 'string' ? error.name : 'Error' },
                'Privacy retention sweep failed',
              ),
            );
        void sweepRetention();
        const timer = setInterval(sweepRetention, 24 * 60 * 60 * 1000);
        timer.unref?.();
        app.locals.retentionTimer = timer;
      }
    },
    (error) =>
      appLogger.error(
        { errorName: typeof error?.name === 'string' ? error.name : 'Error' },
        'MongoDB connection unavailable; readiness remains false',
      ),
  );

  let closing;
  async function close(signal = 'shutdown') {
    if (closing) return closing;
    closing = (async () => {
      appLogger.info({ signal }, 'Shutting down API');
      clearInterval(app.locals.maintenanceTimer);
      clearInterval(app.locals.retentionTimer);
      const timeout = setTimeout(() => server.closeAllConnections(), 10000);
      timeout.unref();
      try {
        if (notificationGateway) await notificationGateway.close();
        if (server.listening)
          await new Promise((resolve, reject) =>
            server.close((error) => (error ? reject(error) : resolve())),
          );
        await databaseConnection;
        await databaseAdapter.disconnect();
      } finally {
        clearTimeout(timeout);
      }
    })();
    return closing;
  }

  return { server, databaseConnection, notificationGateway, close };
}
