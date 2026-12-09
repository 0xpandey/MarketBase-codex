export class AuthApiError extends Error {
  constructor(status, code, data) {
    super('The authentication request could not be completed.');
    this.name = 'AuthApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export function createAuthApi({
  baseUrl = import.meta.env.VITE_API_BASE_URL,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (typeof baseUrl !== 'string' || !baseUrl) throw new TypeError('An API base URL is required.');
  if (typeof fetchImpl !== 'function') throw new TypeError('A fetch implementation is required.');

  async function request(path, { method = 'GET', body, accessToken, csrfToken } = {}) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    if (csrfToken) headers['X-CSRF-Token'] = csrfToken;

    const response = await fetchImpl(`${baseUrl}${path}`, {
      method,
      credentials: 'include',
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.status === 204) return undefined;
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new AuthApiError(response.status, payload?.error?.code, payload?.data);
    }
    return payload?.data && payload?.meta ? { ...payload.data, meta: payload.meta } : payload?.data;
  }

  return Object.freeze({
    request,
    acceptInvitation: (token, password) =>
      request('/auth/invitations/accept', { method: 'POST', body: { token, password } }),
    completePasswordReset: (token, password) =>
      request('/auth/password-resets/complete', { method: 'POST', body: { token, password } }),
    bootstrapCsrf: () => request('/auth/csrf'),
    login: (email, password) =>
      request('/auth/login', { method: 'POST', body: { email, password } }),
    refresh: (csrfToken) => request('/auth/refresh', { method: 'POST', body: {}, csrfToken }),
    currentUser: (accessToken) => request('/auth/me', { accessToken }),
    logout: (csrfToken) => request('/auth/logout', { method: 'POST', body: {}, csrfToken }),
    startAdminEnrollment: (challengeToken, csrfToken) =>
      request('/auth/mfa/enrollment/start', {
        method: 'POST',
        body: { challengeToken },
        csrfToken,
      }),
    verifyAdminEnrollment: (challengeToken, code, csrfToken) =>
      request('/auth/mfa/enrollment/verify', {
        method: 'POST',
        body: { challengeToken, code },
        csrfToken,
      }),
    verifyMfa: (challengeToken, code, csrfToken) =>
      request('/auth/mfa/verify', {
        method: 'POST',
        body: { challengeToken, code },
        csrfToken,
      }),
    startEmployeeEnrollment: (password, accessToken, csrfToken) =>
      request('/auth/mfa/employee/enrollment/start', {
        method: 'POST',
        body: { password },
        accessToken,
        csrfToken,
      }),
    verifyEmployeeEnrollment: (code, accessToken, csrfToken) =>
      request('/auth/mfa/employee/enrollment/verify', {
        method: 'POST',
        body: { code },
        accessToken,
        csrfToken,
      }),
    regenerateRecoveryCodes: (password, code, accessToken, csrfToken) =>
      request('/auth/mfa/recovery-codes/regenerate', {
        method: 'POST',
        body: { password, code },
        accessToken,
        csrfToken,
      }),
    disableEmployeeMfa: (password, code, accessToken, csrfToken) =>
      request('/auth/mfa/disable', {
        method: 'POST',
        body: { password, code },
        accessToken,
        csrfToken,
      }),
  });
}
