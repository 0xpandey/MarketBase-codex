const LOCK_NAME = 'marketpulse:auth-refresh';
const CHANNEL_NAME = 'marketpulse:auth-state';
const ALLOWED_MESSAGES = new Set([
  'session-refreshed',
  'session-expired',
  'user-logged-out',
  'auth-state-changed',
]);

export class WebLocksUnavailableError extends Error {
  constructor() {
    super('This browser does not support Web Locks required for session refresh.');
    this.name = 'WebLocksUnavailableError';
  }
}

function isAllowedMessage(message) {
  return (
    message &&
    typeof message === 'object' &&
    !Array.isArray(message) &&
    Object.keys(message).length === 1 &&
    ALLOWED_MESSAGES.has(message.type)
  );
}

export function createAuthRefreshCoordinator({
  navigatorObject = globalThis.navigator,
  broadcastChannelFactory = (name) => new globalThis.BroadcastChannel(name),
  onAuthStateMessage = () => {},
} = {}) {
  const locks = navigatorObject?.locks;
  if (!locks || typeof locks.request !== 'function') {
    throw new WebLocksUnavailableError();
  }

  let channel;
  try {
    if (typeof broadcastChannelFactory === 'function') {
      channel = broadcastChannelFactory(CHANNEL_NAME);
      if (channel && typeof channel.addEventListener === 'function') {
        channel.addEventListener('message', (event) => {
          if (isAllowedMessage(event.data)) onAuthStateMessage(event.data.type);
        });
      }
    }
  } catch {
    channel = undefined;
  }

  async function withLock(callback) {
    if (typeof callback !== 'function') {
      throw new TypeError('A lock callback is required.');
    }
    return locks.request(LOCK_NAME, async (lock) => {
      if (!lock) throw new WebLocksUnavailableError();
      return callback();
    });
  }

  return Object.freeze({
    withLock,

    async refreshIfNeeded({ verifySession, refreshSession }) {
      if (typeof verifySession !== 'function' || typeof refreshSession !== 'function') {
        throw new TypeError('Session verification and refresh callbacks are required.');
      }
      return withLock(async () => {
        const session = await verifySession();
        if (session) return Object.freeze({ refreshed: false, session });
        const refreshedSession = await refreshSession();
        return Object.freeze({ refreshed: true, session: refreshedSession });
      });
    },

    publishAuthState(type) {
      if (!ALLOWED_MESSAGES.has(type)) throw new TypeError('Unsupported auth state message.');
      channel?.postMessage({ type });
    },

    close() {
      channel?.close?.();
    },
  });
}
