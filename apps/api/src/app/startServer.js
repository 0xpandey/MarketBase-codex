import { createServer } from 'node:http';
import { env } from '../config/env.js';
import { createApp } from './createApp.js';
import { database } from '../infrastructure/database/connection.js';
import { logger } from '../infrastructure/logging/logger.js';

export async function startServer({
  app = createApp(),
  databaseAdapter = database,
  appLogger = logger,
  host = env.API_HOST,
  port = env.API_PORT,
} = {}) {
  const server = createServer(app);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  appLogger.info({ host, port: server.address().port }, 'API listening');

  const databaseConnection = databaseAdapter.connect().then(
    () => appLogger.info('MongoDB connected'),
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
      const timeout = setTimeout(() => server.closeAllConnections(), 10000);
      timeout.unref();
      try {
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

  return { server, databaseConnection, close };
}
