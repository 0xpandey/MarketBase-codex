import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.jsx';

vi.mock('socket.io-client', () => ({
  io: vi.fn(() => ({ on: vi.fn(), disconnect: vi.fn() })),
}));

function jsonResponse(status, data) {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: vi.fn().mockResolvedValue(status === 204 ? undefined : data),
  };
}

function installLocks() {
  let tail = Promise.resolve();
  const locks = {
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
  Object.defineProperty(navigator, 'locks', { configurable: true, value: locks });
  return locks;
}

function installBroadcastChannel() {
  let channel;
  class TestBroadcastChannel {
    constructor() {
      channel = this;
      this.listeners = new Set();
    }

    addEventListener(_type, listener) {
      this.listeners.add(listener);
    }

    postMessage() {}

    close() {}

    dispatch(type) {
      for (const listener of this.listeners) listener({ data: { type } });
    }
  }
  vi.stubGlobal('BroadcastChannel', TestBroadcastChannel);
  return () => channel;
}

function startApi({
  role = 'Sales Representative',
  login,
  mfaStart,
  adminVerify,
  logout,
  restore = false,
} = {}) {
  const calls = [];
  const fetchMock = vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith('/auth/csrf'))
      return jsonResponse(200, { data: { csrfToken: 'signed-csrf' } });
    if (url.endsWith('/auth/refresh'))
      return restore
        ? jsonResponse(200, { data: { accessToken: 'access-restored' } })
        : jsonResponse(401, { error: { code: 'AUTHENTICATION_FAILED' } });
    if (url.endsWith('/auth/login'))
      return login
        ? login(options)
        : jsonResponse(200, {
            data: {
              accessToken: 'access-login',
              user: {
                id: 'current-user',
                email: 'employee@example.test',
                role,
              },
            },
          });
    if (url.endsWith('/auth/mfa/enrollment/start'))
      return mfaStart
        ? mfaStart(options)
        : jsonResponse(200, {
            data: {
              secret: 'synthetic-setup-key',
              provisioningUri: 'otpauth://totp/marketpulse',
              challengeToken: 'enrollment-verification-challenge',
            },
          });
    if (url.endsWith('/auth/mfa/enrollment/verify'))
      return adminVerify
        ? adminVerify(options)
        : jsonResponse(200, {
            data: {
              accessToken: 'access-admin',
              user: {
                id: 'admin-id',
                email: 'employee@example.test',
                role: 'Admin',
              },
              recoveryCodes: ['safe-a', 'safe-b'],
            },
          });
    if (url.endsWith('/auth/mfa/verify'))
      return jsonResponse(200, {
        data: {
          accessToken: 'access-mfa',
          user: {
            id: 'current-user',
            email: 'employee@example.test',
            role,
          },
        },
      });
    if (url.endsWith('/auth/password-resets/complete'))
      return jsonResponse(200, { data: { completed: true } });
    if (url.includes('/marketing/overview'))
      return jsonResponse(200, {
        data: {
          overview: {
            engagement: {
              totalEvents: 0,
              anonymousEvents: 0,
              associatedEvents: 0,
              recent: [],
              pagination: { totalPages: 1 },
            },
            intent: { companies: [], pagination: { totalPages: 1 } },
            enquiries: { totalEnquiries: 0 },
          },
        },
      });
    if (url.endsWith('/auth/me'))
      return jsonResponse(200, {
        data: {
          user: {
            id: 'current-user',
            email: 'employee@example.test',
            role,
          },
        },
      });
    if (url.includes('/companies/sales-representatives'))
      return jsonResponse(200, { data: { representatives: [] } });
    if (url.includes('/companies'))
      return jsonResponse(200, {
        data: { companies: [] },
        meta: { pagination: { total: 0, pages: 1, page: 1, limit: 20 } },
      });
    if (url.endsWith('/auth/logout')) return logout ? logout(options) : jsonResponse(204);
    if (url.includes('/dashboard?'))
      return jsonResponse(200, { data: { dashboard: { currentState: {}, periodActivity: {} } } });
    throw new Error(`Unexpected API request: ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return calls;
}

async function enrollAdminAndShowRecoveryCodes() {
  await screen.findByRole('heading', { name: /welcome back/i });
  fireEvent.change(screen.getByLabelText(/work email/i), {
    target: { value: 'admin@example.test' },
  });
  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'password-value' } });
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
  await screen.findByText('synthetic-setup-key');
  fireEvent.change(screen.getByLabelText(/authenticator code/i), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: /verify authenticator/i }));
  await screen.findByText('safe-a');
}

beforeEach(() => {
  installLocks();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('MarketPulse authentication application', () => {
  it('shows an explicit startup loading state and never flashes protected content', async () => {
    startApi();
    render(<App />);
    expect(screen.getByText(/checking your secure session/i)).toBeInTheDocument();
    expect(screen.queryByText(/you’re signed in/i)).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: /welcome back/i })).toBeInTheDocument();
  });

  it('handles generic login failures without identifying an account', async () => {
    startApi({ login: () => jsonResponse(401, { error: { code: 'AUTHENTICATION_FAILED' } }) });
    render(<App />);
    await screen.findByRole('heading', { name: /welcome back/i });
    fireEvent.change(screen.getByLabelText(/work email/i), {
      target: { value: 'unknown@example.test' },
    });
    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'wrong-password' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /authentication could not be completed/i,
    );
    expect(screen.queryByText(/account does not exist/i)).not.toBeInTheDocument();
  });

  it('completes a one-time password reset, revokes the current client session, and returns to sign-in', async () => {
    const calls = startApi({ restore: true });
    window.history.replaceState(null, '', '/#reset=one-time-reset');
    render(<App />);

    await screen.findByRole('heading', { name: 'Choose a new password' });
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'a secure new passphrase' },
    });
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'a different passphrase' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/passwords do not match/i);
    expect(calls.some(({ url }) => url.endsWith('/auth/password-resets/complete'))).toBe(false);

    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'a secure new passphrase' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }));

    expect(await screen.findByRole('heading', { name: /welcome back/i })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/password updated/i);
    const completionCall = calls.find(({ url }) => url.endsWith('/auth/password-resets/complete'));
    expect(completionCall.options.method).toBe('POST');
    expect(JSON.parse(completionCall.options.body)).toEqual({
      token: 'one-time-reset',
      password: 'a secure new passphrase',
    });
    expect(calls.some(({ url }) => url.endsWith('/auth/logout'))).toBe(true);
    expect(screen.queryByText('employee@example.test')).not.toBeInTheDocument();
  });

  it('logs in and enters the protected shell using backend identity data', async () => {
    const calls = startApi();
    render(<App />);
    await screen.findByRole('heading', { name: /welcome back/i });
    fireEvent.change(screen.getByLabelText(/work email/i), {
      target: { value: 'employee@example.test' },
    });
    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'password-value' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.getAllByText('employee@example.test').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Sales Representative')).not.toHaveLength(0);
    expect(calls.some(({ url }) => url.endsWith('/auth/csrf'))).toBe(true);
    expect(calls.some(({ url }) => url.endsWith('/auth/me'))).toBe(false);
  });

  it('restores the session identity from /auth/me after refresh', async () => {
    const calls = startApi({ restore: true, role: 'Marketing Manager' });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Marketing overview' })).toBeInTheDocument();
    expect(await screen.findAllByText('Marketing Manager')).not.toHaveLength(0);
    expect(
      calls.some(
        ({ url, options }) =>
          url.endsWith('/auth/me') && options.headers.Authorization === 'Bearer access-restored',
      ),
    ).toBe(true);
  });

  it('enforces Admin enrollment and reveals recovery codes only after verified enrollment', async () => {
    const calls = startApi({
      role: 'Admin',
      login: () =>
        jsonResponse(200, {
          data: { mfaRequired: true, challengeToken: 'restricted', purpose: 'adminEnrollment' },
        }),
    });
    render(<App />);
    await screen.findByRole('heading', { name: /welcome back/i });
    fireEvent.change(screen.getByLabelText(/work email/i), {
      target: { value: 'admin@example.test' },
    });
    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'password-value' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByText('synthetic-setup-key')).toBeInTheDocument();
    expect(screen.queryByText('safe-a')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/authenticator code/i), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: /verify authenticator/i }));

    expect(await screen.findByText('safe-a')).toBeInTheDocument();
    expect(screen.getByText(/store these codes somewhere secure/i)).toBeInTheDocument();
    expect(
      calls.find(({ url }) => url.endsWith('/auth/mfa/enrollment/start')).options.headers[
        'X-CSRF-Token'
      ],
    ).toBe('signed-csrf');
    const adminVerification = calls.find(({ url }) => url.endsWith('/auth/mfa/enrollment/verify'));
    expect(adminVerification.options.headers['X-CSRF-Token']).toBe('signed-csrf');
    expect(JSON.parse(adminVerification.options.body).challengeToken).toBe(
      'enrollment-verification-challenge',
    );
    fireEvent.click(screen.getByRole('button', { name: /i’ve saved these codes/i }));
    expect(await screen.findByRole('button', { name: 'Dashboard' })).toBeInTheDocument();
  });

  it('clears recovery codes after same-tab logout', async () => {
    startApi({
      role: 'Admin',
      login: () =>
        jsonResponse(200, {
          data: { mfaRequired: true, challengeToken: 'restricted', purpose: 'adminEnrollment' },
        }),
    });
    render(<App />);
    await enrollAdminAndShowRecoveryCodes();
    fireEvent.click(screen.getByRole('button', { name: /saved these codes/i }));
    await screen.findByRole('heading', { name: 'Dashboard' });
    fireEvent.click(screen.getByRole('button', { name: /sign out/i }));
    await screen.findByRole('heading', { name: /welcome back/i });
    expect(screen.queryByText('safe-a')).not.toBeInTheDocument();
  });

  it.each(['user-logged-out', 'session-expired'])(
    'clears recovery codes after cross-tab %s and does not render them unauthenticated',
    async (message) => {
      const getChannel = installBroadcastChannel();
      startApi({
        role: 'Admin',
        login: () =>
          jsonResponse(200, {
            data: { mfaRequired: true, challengeToken: 'restricted', purpose: 'adminEnrollment' },
          }),
      });
      render(<App />);
      await enrollAdminAndShowRecoveryCodes();

      act(() => getChannel().dispatch(message));

      expect(await screen.findByRole('heading', { name: /welcome back/i })).toBeInTheDocument();
      expect(screen.queryByText('safe-a')).not.toBeInTheDocument();
    },
  );

  it('supports recovery-code verification and handles an expired challenge safely', async () => {
    startApi({
      login: () =>
        jsonResponse(200, {
          data: { mfaRequired: true, challengeToken: 'expired-challenge', purpose: 'mfaLogin' },
        }),
    });
    render(<App />);
    await screen.findByRole('heading', { name: /welcome back/i });
    fireEvent.change(screen.getByLabelText(/work email/i), {
      target: { value: 'employee@example.test' },
    });
    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'password-value' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    await screen.findByRole('heading', { name: /verify your identity/i });
    fireEvent.click(screen.getByRole('button', { name: /use a recovery code/i }));
    fireEvent.change(screen.getByLabelText(/recovery code/i), {
      target: { value: 'recovery-one' },
    });
    fireEvent.click(screen.getByRole('button', { name: /verify and continue/i }));
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
  });

  it('shows role-aware security navigation and logs out with a CSRF header', async () => {
    const calls = startApi({ role: 'Marketing Manager' });
    render(<App />);
    await screen.findByRole('heading', { name: /welcome back/i });
    fireEvent.change(screen.getByLabelText(/work email/i), {
      target: { value: 'marketing@example.test' },
    });
    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'password-value' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    await screen.findByRole('heading', { name: 'Marketing overview' });
    fireEvent.click(screen.getByRole('button', { name: /security/i }));
    expect(
      await screen.findByRole('heading', { name: /protect your account/i }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /sign out/i }));
    expect(await screen.findByRole('heading', { name: /welcome back/i })).toBeInTheDocument();
    const logoutCall = calls.find(({ url }) => url.endsWith('/auth/logout'));
    expect(logoutCall.options.headers['X-CSRF-Token']).toBe('signed-csrf');
  });

  it.each(['Admin', 'Sales Manager', 'Sales Representative', 'Marketing Manager'])(
    'renders the authenticated %s role from the backend',
    async (role) => {
      startApi({ role });
      render(<App />);
      await screen.findByRole('heading', { name: /welcome back/i });
      fireEvent.change(screen.getByLabelText(/work email/i), {
        target: { value: 'person@example.test' },
      });
      fireEvent.change(screen.getByLabelText(/^password$/i), {
        target: { value: 'password-value' },
      });
      fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
      expect(await screen.findAllByText(role)).not.toHaveLength(0);
      if (role === 'Admin') {
        expect(screen.queryByRole('button', { name: /security/i })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: /employees/i })).toBeInTheDocument();
      } else {
        expect(screen.getByRole('button', { name: /security/i })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /employees/i })).not.toBeInTheDocument();
      }
      if (role === 'Marketing Manager') {
        expect(screen.queryByRole('button', { name: /^leads$/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /sales pipeline/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /^activities$/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Demo requests' })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Marketing overview' }));
        expect(
          await screen.findByRole('heading', { name: 'Marketing overview' }),
        ).toBeInTheDocument();
      } else {
        expect(screen.getByRole('button', { name: /^leads$/i })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /sales pipeline/i })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /^activities$/i })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Demo requests' })).toBeInTheDocument();
      }
    },
  );

  it('surfaces unsupported Web Locks instead of attempting a fallback', async () => {
    Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);
    expect(
      await screen.findByRole('heading', { name: /secure sign-in unavailable/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/Web Locks support/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
