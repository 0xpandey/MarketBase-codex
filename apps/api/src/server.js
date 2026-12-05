import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { startServer } from './app/startServer.js';
import { logger } from './infrastructure/logging/logger.js';

export { startServer } from './app/startServer.js';

async function run() {
  try {
    const running = await startServer();
    for (const signal of ['SIGINT', 'SIGTERM']) {
      process.once(signal, () => {
        void running.close(signal).then(
          () => logger.info({ signal }, 'API shutdown complete'),
          (error) => {
            logger.error({ err: error, signal }, 'API shutdown failed');
            process.exitCode = 1;
          },
        );
      });
    }
  } catch (error) {
    logger.fatal({ err: error }, 'API startup failed');
    process.exitCode = 1;
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : '';
if (invokedPath === import.meta.url) void run();
