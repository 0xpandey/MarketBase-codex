import { describe, expect, it, vi } from 'vitest';
import {
  createAuthRefreshCoordinator,
  WebLocksUnavailableError,
} from './authRefreshCoordinator.js';

function createChannel() {
  const listeners = new Set();
  return {
    addEventListener: (_type, listener) => listeners.add(listener),
    postMessage: vi.fn(),
    close: vi.fn(),
    dispatch(data) {
      for (const listener of listeners) listener({ data });
    },
  };
}

function createSerialLocks() {
  let tail = Promise.resolve();
  return {
    request: vi.fn(async (_name, callback) => {
      const previous = tail;
      let release;
      tail = new Promise((resolve) => {
        release = resolve;
      });
      await previous;
      try {
        return await callback({ name: 'marketpulse:auth-refresh' });
      } finally {
        release();
      }
    }),
  };
}

describe('auth refresh coordinator', () => {
  it('requires Web Locks and never silently runs refresh without a lock', () => {
    expect(() => createAuthRefreshCoordinator({ navigatorObject: {} })).toThrow(
      WebLocksUnavailableError,
    );
  });

  it('checks the session inside the shared lock and refreshes only when still needed', async () => {
    const locks = createSerialLocks();
    const channel = createChannel();
    let session = null;
    const refreshSession = vi.fn(async () => {
      session = { accessToken: 'kept in memory only' };
      return session;
    });
    const coordinator = createAuthRefreshCoordinator({
      navigatorObject: { locks },
      broadcastChannelFactory: () => channel,
    });
    const callbacks = {
      verifySession: vi.fn(async () => session),
      refreshSession,
    };

    const [first, second] = await Promise.all([
      coordinator.refreshIfNeeded(callbacks),
      coordinator.refreshIfNeeded(callbacks),
    ]);
    expect(locks.request).toHaveBeenCalledTimes(2);
    expect(locks.request).toHaveBeenCalledWith('marketpulse:auth-refresh', expect.any(Function));
    expect(refreshSession).toHaveBeenCalledOnce();
    expect(first.refreshed).toBe(true);
    expect(second).toEqual({ refreshed: false, session });
    coordinator.close();
    expect(channel.close).toHaveBeenCalledOnce();
  });

  it('runs CSRF bootstrap work and refresh through the same named Web Lock', async () => {
    const locks = createSerialLocks();
    const coordinator = createAuthRefreshCoordinator({
      navigatorObject: { locks },
      broadcastChannelFactory: () => null,
    });
    const bootstrap = vi.fn(async () => 'signed-csrf-token');
    const refresh = vi.fn(async () => 'rotated-access-token');

    await coordinator.withLock(async () => {
      await bootstrap();
      await refresh();
    });
    await coordinator.refreshIfNeeded({
      verifySession: async () => null,
      refreshSession: async () => 'restored-session',
    });

    expect(locks.request).toHaveBeenNthCalledWith(
      1,
      'marketpulse:auth-refresh',
      expect.any(Function),
    );
    expect(locks.request).toHaveBeenNthCalledWith(
      2,
      'marketpulse:auth-refresh',
      expect.any(Function),
    );
    expect(bootstrap).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('keeps rejected refresh work inside the lock callback so the browser releases the lock', async () => {
    const locks = createSerialLocks();
    const coordinator = createAuthRefreshCoordinator({
      navigatorObject: { locks },
      broadcastChannelFactory: () => null,
    });
    await expect(
      coordinator.refreshIfNeeded({
        verifySession: async () => null,
        refreshSession: async () => {
          throw new Error('refresh rejected');
        },
      }),
    ).rejects.toThrow('refresh rejected');
    await expect(
      coordinator.refreshIfNeeded({
        verifySession: async () => ({ active: true }),
        refreshSession: vi.fn(),
      }),
    ).resolves.toMatchObject({ refreshed: false });
  });

  it('broadcasts only credential-free allowlisted message types', () => {
    const channel = createChannel();
    const onAuthStateMessage = vi.fn();
    const coordinator = createAuthRefreshCoordinator({
      navigatorObject: { locks: createSerialLocks() },
      broadcastChannelFactory: () => channel,
      onAuthStateMessage,
    });

    coordinator.publishAuthState('session-refreshed');
    expect(channel.postMessage).toHaveBeenCalledWith({ type: 'session-refreshed' });
    channel.dispatch({ type: 'session-expired' });
    channel.dispatch({ type: 'session-refreshed', accessToken: 'must-not-be-forwarded' });
    channel.dispatch({ type: 'arbitrary-message' });
    expect(onAuthStateMessage).toHaveBeenCalledOnce();
    expect(onAuthStateMessage).toHaveBeenCalledWith('session-expired');
    expect(() => coordinator.publishAuthState('access-token')).toThrow(TypeError);
  });
});
