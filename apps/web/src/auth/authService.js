import { AuthApiError } from './authApi.js';

const ACCESS_TOKEN_LIFETIME_MS = 10 * 60 * 1000;
const REFRESH_SKEW_MS = 45 * 1000;

export class AuthContractError extends Error {
  constructor() {
    super('The authentication service returned an unexpected response.');
    this.name = 'AuthContractError';
  }
}

function userFromResponse(response) {
  const user = response?.data?.user ?? response?.user;
  if (
    !user ||
    typeof user.id !== 'string' ||
    typeof user.email !== 'string' ||
    !['Admin', 'Sales Manager', 'Sales Representative', 'Marketing Manager'].includes(user.role)
  ) {
    throw new AuthContractError();
  }
  return Object.freeze({ id: user.id, email: user.email, role: user.role });
}

export function createAuthService({ api, coordinator, now = () => Date.now() }) {
  if (!api || !coordinator) throw new TypeError('Authentication API and coordinator are required.');

  let session = null;
  let csrfToken = null;
  let restoration;
  const listeners = new Set();

  function snapshot() {
    return session ? Object.freeze({ user: session.user, expiresAt: session.expiresAt }) : null;
  }

  function notify() {
    for (const listener of listeners) listener(snapshot());
  }

  function clearSession() {
    session = null;
    csrfToken = null;
    notify();
  }

  async function bootstrapCsrf() {
    const response = await api.bootstrapCsrf();
    const nextToken = response?.csrfToken;
    if (typeof nextToken !== 'string' || !nextToken) throw new AuthContractError();
    csrfToken = nextToken;
    return csrfToken;
  }

  async function establishSession(accessToken, identity) {
    if (typeof accessToken !== 'string' || !accessToken) throw new AuthContractError();
    const currentIdentity = identity
      ? { data: { user: identity } }
      : await api.currentUser(accessToken);
    session = {
      accessToken,
      user: userFromResponse(currentIdentity),
      expiresAt: now() + ACCESS_TOKEN_LIFETIME_MS,
    };
    notify();
    return snapshot();
  }

  async function refreshInsideLock() {
    await bootstrapCsrf();
    const refreshed = await api.refresh(csrfToken);
    await bootstrapCsrf();
    await establishSession(refreshed?.accessToken);
    coordinator.publishAuthState('session-refreshed');
    return { accessToken: session.accessToken, user: session.user, expiresAt: session.expiresAt };
  }

  async function refresh({ force = false } = {}) {
    try {
      const result = await coordinator.refreshIfNeeded({
        verifySession: async () =>
          !force && session && session.expiresAt > now() + REFRESH_SKEW_MS ? session : null,
        refreshSession: refreshInsideLock,
      });
      if (result.refreshed) return restoredSnapshot(result.session);
      return snapshot();
    } catch (error) {
      if (error instanceof AuthApiError && error.status === 401) {
        clearSession();
        coordinator.publishAuthState('session-expired');
        return null;
      }
      throw error;
    }
  }

  function restoredSnapshot(restored) {
    return restored
      ? Object.freeze({ user: restored.user, expiresAt: restored.expiresAt })
      : snapshot();
  }

  async function restore() {
    if (!restoration) restoration = refresh({ force: true });
    return restoration;
  }

  async function withCsrfAction(action) {
    return coordinator.withLock(async () => {
      await bootstrapCsrf();
      return action(csrfToken);
    });
  }

  return Object.freeze({
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot,
    restore,
    async request(path, options = {}) {
      if (!session) throw new AuthApiError(401, 'UNAUTHENTICATED');
      try {
        return await api.request(path, { ...options, accessToken: session.accessToken });
      } catch (error) {
        if (!(error instanceof AuthApiError) || error.status !== 401) throw error;
        const refreshed = await refresh({ force: true });
        if (!refreshed || !session) throw error;
        return api.request(path, { ...options, accessToken: session.accessToken });
      }
    },
    async login(email, password) {
      return coordinator.withLock(async () => {
        const response = await api.login(email, password);
        if (response?.mfaRequired) {
          if (
            typeof response.challengeToken !== 'string' ||
            !['adminEnrollment', 'mfaLogin'].includes(response.purpose)
          ) {
            throw new AuthContractError();
          }
          return Object.freeze({
            kind: response.purpose === 'adminEnrollment' ? 'adminEnrollment' : 'mfaLogin',
            challengeToken: response.challengeToken,
          });
        }
        await bootstrapCsrf();
        const nextSession = await establishSession(response?.accessToken, response?.user);
        return Object.freeze({ kind: 'authenticated', session: nextSession });
      });
    },
    completePasswordReset(token, password) {
      return api.completePasswordReset(token, password);
    },
    async startAdminEnrollment(challengeToken) {
      return withCsrfAction((token) => api.startAdminEnrollment(challengeToken, token));
    },
    async verifyAdminEnrollment(challengeToken, code) {
      const result = await withCsrfAction(async (token) => {
        const verified = await api.verifyAdminEnrollment(challengeToken, code, token);
        await bootstrapCsrf();
        const nextSession = await establishSession(verified?.accessToken, verified?.user);
        return { session: nextSession, recoveryCodes: verified?.recoveryCodes };
      });
      if (!Array.isArray(result.recoveryCodes) || result.recoveryCodes.length === 0) {
        throw new AuthContractError();
      }
      return Object.freeze({ ...result, recoveryCodes: [...result.recoveryCodes] });
    },
    async verifyMfa(challengeToken, code) {
      return withCsrfAction(async (token) => {
        const verified = await api.verifyMfa(challengeToken, code, token);
        await bootstrapCsrf();
        return establishSession(verified?.accessToken, verified?.user);
      });
    },
    async startEmployeeEnrollment(password) {
      if (!session) throw new AuthApiError(401, 'UNAUTHENTICATED');
      return withCsrfAction((token) =>
        api.startEmployeeEnrollment(password, session.accessToken, token),
      );
    },
    async verifyEmployeeEnrollment(code) {
      if (!session) throw new AuthApiError(401, 'UNAUTHENTICATED');
      return withCsrfAction((token) =>
        api.verifyEmployeeEnrollment(code, session.accessToken, token),
      );
    },
    async regenerateRecoveryCodes(password, code) {
      if (!session) throw new AuthApiError(401, 'UNAUTHENTICATED');
      return withCsrfAction((token) =>
        api.regenerateRecoveryCodes(password, code, session.accessToken, token),
      );
    },
    async disableEmployeeMfa(password, code) {
      if (!session) throw new AuthApiError(401, 'UNAUTHENTICATED');
      return withCsrfAction((token) =>
        api.disableEmployeeMfa(password, code, session.accessToken, token),
      );
    },
    async logout() {
      try {
        await withCsrfAction((token) => api.logout(token));
      } finally {
        clearSession();
        coordinator.publishAuthState('user-logged-out');
      }
    },
    refresh,
    async getSocketAccessToken() {
      if (!session) return null;
      if (session.expiresAt <= now() + REFRESH_SKEW_MS) await refresh({ force: true });
      return session?.accessToken ?? null;
    },
    close() {
      coordinator.close();
    },
    handleAuthStateMessage(type) {
      if (type === 'session-expired' || type === 'user-logged-out') clearSession();
    },
  });
}
