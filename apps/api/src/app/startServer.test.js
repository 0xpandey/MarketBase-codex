import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './createApp.js';
import { startServer } from './startServer.js';

describe('API server composition', () => {
  let running;

  afterEach(async () => {
    if (running) await running.close();
    running = undefined;
  });

  it('starts only through startServer and injects database infrastructure', async () => {
    const databaseAdapter = {
      connect: vi.fn().mockResolvedValue(undefined),
      disconnect: vi.fn().mockResolvedValue(undefined),
      isReady: vi.fn(() => true),
    };
    const appLogger = { info: vi.fn(), error: vi.fn() };
    const app = createApp({ databaseAdapter, appLogger });

    expect(databaseAdapter.connect).not.toHaveBeenCalled();
    running = await startServer({ app, databaseAdapter, appLogger, host: '127.0.0.1', port: 0 });
    await running.databaseConnection;

    const address = running.server.address();
    expect(address).toBeTruthy();
    expect(databaseAdapter.connect).toHaveBeenCalledOnce();
    const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/health/ready`);
    expect(response.status).toBe(200);
    await running.close();
    running = undefined;
    expect(databaseAdapter.disconnect).toHaveBeenCalledOnce();
  });
});
