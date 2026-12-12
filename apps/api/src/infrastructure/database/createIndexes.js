import { readdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve, dirname } from 'node:path';
import mongoose from 'mongoose';
import { logger } from '../logging/logger.js';
import { database } from './connection.js';

const modulesRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../modules');

async function modelFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) return modelFiles(path);
      return entry.isFile() && entry.name.endsWith('.model.js') ? [path] : [];
    }),
  );
  return nested.flat();
}

try {
  for (const file of await modelFiles(modulesRoot)) await import(pathToFileURL(file));
  await database.connect();
  const results = await Promise.all(
    Object.values(mongoose.models).map(async (model) => {
      await model.createIndexes();
      return model.modelName;
    }),
  );
  logger.info({ modelCount: results.length }, 'Database indexes initialized');
} catch (error) {
  logger.error({ errorName: error?.name ?? 'Error' }, 'Database index initialization failed');
  process.exitCode = 1;
} finally {
  await database.disconnect();
}
