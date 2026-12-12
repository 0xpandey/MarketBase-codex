import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AuthApiError, createAuthApi } from './auth/authApi.js';
import { createAuthService } from './auth/authService.js';
const CompaniesPage = lazy(() => import('./companies/CompaniesPage.jsx'));
const RecordsPage = lazy(() => import('./records/RecordsPage.jsx'));
const SalesPipelinePage = lazy(() => import('./leads/SalesPipelinePage.jsx'));
const ActivitiesPage = lazy(() => import('./activities/ActivitiesPage.jsx'));
const EmployeesPage = lazy(() => import('./employees/EmployeesPage.jsx'));
const MarketingPage = lazy(() => import('./marketing/MarketingPage.jsx'));
const CampaignsPage = lazy(() => import('./marketing/CampaignsPage.jsx'));
const DemoEnquiriesPage = lazy(() => import('./demoEnquiries/DemoEnquiriesPage.jsx'));
const DashboardPage = lazy(() => import('./analytics/DashboardPage.jsx'));
const TasksPage = lazy(() => import('./tasks/TasksPage.jsx'));
import {
  createAuthRefreshCoordinator,
  WebLocksUnavailableError,
} from './auth/authRefreshCoordinator.js';

function messageFor(error) {
  if (error instanceof WebLocksUnavailableError) {
    return 'This browser cannot securely coordinate sessions across tabs. Use a browser with Web Locks support to sign in.';
  }
  if (error instanceof AuthApiError && error.status === 401) {
    return 'Authentication could not be completed. Check your details or verification code and try again.';
  }
  return 'We could not complete that request. Please try again.';
}

function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none">
          <path d="M12 2.8 21.2 8v8L12 21.2 2.8 16V8L12 2.8Z" />
          <path d="m7.5 9.4 4.5-2.6 4.5 2.6v5.2L12 17.2l-4.5-2.6V9.4Z" />
          <path d="m3.6 8.5 4 2.3m8.8 0 4-2.3M8 13.2l4 2.3 4-2.3" />
        </svg>
      </span>
      <span>MarketPulse</span>
    </div>
  );
}

function NavIcon({ name }) {
  const paths = {
    companies: (
      <>
        <rect x="3" y="7" width="18" height="14" rx="2" />
        <path d="M8 7V4h8v3M8 11v2m4-2v2m4-2v2M8 16v2m4-2v2m4-2v2" />
      </>
    ),
    contacts: (
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M3.5 20a5.5 5.5 0 0 1 11 0M16 5.5a3 3 0 0 1 0 5.8M17 14a5 5 0 0 1 3.5 4.8" />
      </>
    ),
    leads: (
      <>
        <path d="M4 19V5m0 14h17M8 15l4-4 3 2 5-6" />
        <path d="M16 7h4v4" />
      </>
    ),
    pipeline: (
      <>
        <rect x="3" y="4" width="5" height="16" rx="1" />
        <rect x="10" y="4" width="5" height="10" rx="1" />
        <rect x="17" y="4" width="5" height="13" rx="1" />
      </>
    ),
    activities: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2M8 3l-2 2m10-2 2 2" />
      </>
    ),
    employees: (
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M3.5 20a5.5 5.5 0 0 1 11 0m1-10a3 3 0 1 0 0-6m1.5 10a5 5 0 0 1 4.5 5" />
      </>
    ),
    security: (
      <>
        <rect x="5" y="10" width="14" height="11" rx="2" />
        <path d="M8 10V7a4 4 0 1 1 8 0v3m-4 4v3" />
      </>
    ),
    marketing: (
      <>
        <path d="M4 19V5m0 14h16M8 15l3-4 3 2 5-7" />
        <path d="M16 6h3v3" />
      </>
    ),
    campaigns: (
      <>
        <path d="M4 5h16v14H4z" />
        <path d="M8 9h8M8 13h5M8 16h3" />
      </>
    ),
    enquiries: (
      <>
        <rect x="4" y="5" width="16" height="14" rx="1" />
        <path d="m5 7 7 5 7-5M8 15h4" />
      </>
    ),
  };
  return (
    <svg
      className="nav-icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}

function NavigationItem({ active, icon, children, onClick, collapsed = false }) {
  return (
    <button
      className={`nav-item${active ? ' active' : ''}`}
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      aria-label={children}
      title={collapsed ? children : undefined}
    >
      <NavIcon name={icon} />
      <span className="nav-label">{children}</span>
    </button>
  );
}

function Loading() {
  return (
    <main className="auth-loading">
      <Brand />
      <div className="loading-indicator" />
      <p>Checking your secure session…</p>
    </main>
  );
}

function Field({ id, label, ...props }) {
  return (
    <label className="field" htmlFor={id}>
      <span>{label}</span>
      <input id={id} {...props} />
    </label>
  );
}

function AuthCard({ children, step = 'Secure employee access' }) {
  return (
    <main className="auth-page">
      <section className="auth-aside">
        <div className="aside-content">
          <Brand />
          <div className="aside-copy">
            <h1>Clarity for every customer conversation.</h1>
            <p>Sign in to your MarketPulse employee workspace.</p>
          </div>
          <p className="aside-footnote">Private workspace · Authorized employees only</p>
        </div>
      </section>
      <section className="auth-main">
        <div className="auth-mobile-brand">
          <Brand />
        </div>
        <div className="auth-card">
          {children}
          <p className="auth-card-step">{step}</p>
        </div>
        <p className="auth-footnote">MarketPulse · Secure employee access</p>
      </section>
    </main>
  );
}

function Login({ onSubmit, busy, error, disabled, notice }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  return (
    <>
      <h2>Welcome back</h2>
      <p className="form-intro">Use your employee credentials to continue.</p>
      {notice && (
        <p className="success-note" role="status">
          {notice}
        </p>
      )}
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(email.trim(), password);
          setPassword('');
        }}
      >
        <Field
          id="email"
          label="Work email"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
          disabled={busy || disabled}
        />
        <Field
          id="password"
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
          disabled={busy || disabled}
        />
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="button button-primary" type="submit" disabled={busy || disabled}>
          {busy ? (
            <>
              <span className="button-spinner" /> Signing in…
            </>
          ) : (
            'Sign in'
          )}
        </button>
      </form>
      <p className="form-note">Need access? Contact your MarketPulse administrator.</p>
    </>
  );
}

function InvitationActivation({ token, onComplete }) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [complete, setComplete] = useState(false);
  async function submit(event) {
    event.preventDefault();
    if (password !== confirmation) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const api = createAuthApi();
      await api.acceptInvitation(token, password);
      setComplete(true);
      setPassword('');
      setConfirmation('');
    } catch {
      setError(
        'This invitation is invalid or expired. Request a new invitation from your administrator.',
      );
    } finally {
      setBusy(false);
    }
  }
  if (complete)
    return (
      <>
        <h2>Account activated</h2>
        <p className="form-intro">
          Your password is set. Sign in to continue with the account security setup required for
          your role.
        </p>
        <button className="button button-primary" type="button" onClick={onComplete}>
          Continue to sign in
        </button>
      </>
    );
  return (
    <>
      <h2>Activate your account</h2>
      <p className="form-intro">Set a password to complete your one-time invitation.</p>
      <form className="form-stack" onSubmit={submit}>
        <Field
          id="activation-password"
          label="Password"
          type="password"
          autoComplete="new-password"
          minLength={12}
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          disabled={busy}
        />
        <Field
          id="activation-confirmation"
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          minLength={12}
          required
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          disabled={busy}
        />
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="button button-primary" type="submit" disabled={busy}>
          {busy ? 'Activating…' : 'Set password and activate'}
        </button>
      </form>
    </>
  );
}

function PasswordResetCompletion({ token, onComplete }) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    setError('');
    if (password !== confirmation) {
      setError('The passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await createAuthApi().completePasswordReset(token, password);
      setPassword('');
      setConfirmation('');
      await onComplete();
    } catch (cause) {
      setError(
        cause?.code === 'PASSWORD_RESET_INVALID'
          ? 'This reset link is invalid, expired, or already used. Ask your administrator for a new link.'
          : cause?.status === 429
            ? 'Too many attempts were made with this link. Ask your administrator for a new one.'
            : 'The password could not be updated. Check the password requirements and try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h2>Choose a new password</h2>
      <p className="form-intro">
        Use at least 12 characters and no more than 72 UTF-8 bytes. Other active sessions will be
        signed out after the change.
      </p>
      <form className="form-stack" onSubmit={submit}>
        <Field
          id="reset-password"
          label="New password"
          type="password"
          autoComplete="new-password"
          minLength={12}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
          disabled={busy}
        />
        <Field
          id="reset-password-confirmation"
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          minLength={12}
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          required
          disabled={busy}
        />
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="button button-primary" type="submit" disabled={busy}>
          {busy ? 'Updating password…' : 'Update password'}
        </button>
      </form>
      <p className="form-note">This single-use reset link expires after 30 minutes.</p>
    </>
  );
}

function Challenge({ onSubmit, onBack, busy, error }) {
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  return (
    <>
      <h2>Verify your identity</h2>
      <p className="form-intro">
        {recovery
          ? 'Enter one of your unused recovery codes.'
          : 'Enter the six-digit code from your authenticator app.'}
      </p>
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(code.trim());
          setCode('');
        }}
      >
        <Field
          id="totp"
          label={recovery ? 'Recovery code' : 'Authenticator code'}
          type="text"
          inputMode={recovery ? 'text' : 'numeric'}
          autoComplete="one-time-code"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          required
          disabled={busy}
          autoFocus
        />
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="button button-primary" type="submit" disabled={busy}>
          {busy ? 'Verifying…' : 'Verify and continue'}
        </button>
      </form>
      <button className="text-button" type="button" onClick={() => setRecovery(!recovery)}>
        {recovery ? 'Use authenticator code' : 'Use a recovery code'}
      </button>
      <button className="back-button" type="button" onClick={onBack} disabled={busy}>
        Back to sign in
      </button>
    </>
  );
}

function SetupForm({ enrollment, onSubmit, busy, error, admin = false }) {
  const [code, setCode] = useState('');
  return (
    <>
      <h2>{admin ? 'Set up required authenticator' : 'Finish authenticator setup'}</h2>
      <p className="form-intro">
        Add this account to an authenticator app, then enter its current code.
      </p>
      <div className="setup-secret">
        <span>Setup key</span>
        <code>{enrollment.secret}</code>
      </div>
      <a className="text-button setup-link" href={enrollment.provisioningUri}>
        Open in an authenticator app
      </a>
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(code.trim());
          setCode('');
        }}
      >
        <Field
          id="setup-code"
          label="Authenticator code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          required
          disabled={busy}
        />
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="button button-primary" type="submit" disabled={busy}>
          {busy ? 'Verifying…' : 'Verify authenticator'}
        </button>
      </form>
    </>
  );
}

function Codes({ codes, onContinue, title = 'Save your recovery codes' }) {
  return (
    <>
      <p className="success-icon" aria-hidden="true">
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M10 17l5-5-5-5M15 12H3" />
          <path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6" />
        </svg>
      </p>
      <h2>{title}</h2>
      <p className="form-intro">
        Store these codes somewhere secure. Each can be used once, and they will not be shown again
        after you leave this screen.
      </p>
      <div className="recovery-list" aria-label="Recovery codes">
        {codes.map((code, index) => (
          <code key={`${index}-${code}`}>{code}</code>
        ))}
      </div>
      <button className="button button-primary" type="button" onClick={onContinue}>
        I’ve saved these codes
      </button>
    </>
  );
}

function EmployeeSecurity({ auth, onWebLocksError }) {
  const [mode, setMode] = useState('menu');
  const [enrollment, setEnrollment] = useState(null);
  const [codes, setCodes] = useState(null);
  const [proofMode, setProofMode] = useState('regenerate');
  const [password, setPassword] = useState('');
  const [proof, setProof] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  function run(action) {
    setBusy(true);
    setError('');
    setNotice('');
    Promise.resolve()
      .then(action)
      .catch((cause) => {
        setError(messageFor(cause));
        if (cause instanceof WebLocksUnavailableError) onWebLocksError(messageFor(cause));
      })
      .finally(() => {
        setBusy(false);
        setPassword('');
        setProof('');
      });
  }

  if (codes)
    return (
      <Codes
        codes={codes}
        onContinue={() => {
          setCodes(null);
          setMode('menu');
        }}
      />
    );
  if (enrollment)
    return (
      <SetupForm
        enrollment={enrollment}
        busy={busy}
        error={error}
        onSubmit={(value) =>
          run(async () => {
            const result = await auth.verifyEmployeeEnrollment(value);
            setCodes(result.recoveryCodes);
            setEnrollment(null);
          })
        }
      />
    );

  if (mode === 'enroll')
    return (
      <>
        <h3>Set up an authenticator</h3>
        <p className="form-intro">Confirm your password to begin enrollment.</p>
        <form
          className="form-stack"
          onSubmit={(event) => {
            event.preventDefault();
            run(async () => setEnrollment(await auth.startEmployeeEnrollment(password)));
          }}
        >
          <Field
            id="employee-password"
            label="Current password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            disabled={busy}
          />
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="button button-primary" type="submit" disabled={busy}>
            {busy ? 'Starting…' : 'Continue'}
          </button>
          <button
            className="back-button"
            type="button"
            onClick={() => setMode('menu')}
            disabled={busy}
          >
            Back
          </button>
        </form>
      </>
    );

  if (mode === 'proof')
    return (
      <>
        <h3>
          {proofMode === 'disable' ? 'Turn off authenticator MFA' : 'Regenerate recovery codes'}
        </h3>
        <p className="form-intro">
          Confirm your password and a current authenticator or recovery code.
        </p>
        <form
          className="form-stack"
          onSubmit={(event) => {
            event.preventDefault();
            run(async () => {
              if (proofMode === 'disable') {
                await auth.disableEmployeeMfa(password, proof);
                setNotice('Authenticator MFA has been disabled.');
                setMode('done');
              } else {
                const result = await auth.regenerateRecoveryCodes(password, proof);
                setCodes(result.recoveryCodes);
              }
            });
          }}
        >
          <Field
            id="proof-password"
            label="Current password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            disabled={busy}
          />
          <Field
            id="proof-code"
            label="Authenticator or recovery code"
            type="text"
            autoComplete="one-time-code"
            value={proof}
            onChange={(event) => setProof(event.target.value)}
            required
            disabled={busy}
          />
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="button button-primary" type="submit" disabled={busy}>
            {busy ? 'Submitting…' : 'Confirm'}
          </button>
          <button
            className="back-button"
            type="button"
            onClick={() => setMode('menu')}
            disabled={busy}
          >
            Back
          </button>
        </form>
      </>
    );

  if (mode === 'done')
    return (
      <>
        <p className="success-note" role="status">
          {notice}
        </p>
        <button className="text-button" type="button" onClick={() => setMode('menu')}>
          Back to security
        </button>
      </>
    );

  return (
    <>
      <h3>Authenticator and recovery</h3>
      <p className="form-intro">
        The server validates your current MFA state and required proof for each operation.
      </p>
      <div className="security-actions">
        <button
          className="button button-secondary"
          type="button"
          onClick={() => {
            setError('');
            setMode('enroll');
          }}
        >
          Set up authenticator
        </button>
        <button
          className="button button-secondary"
          type="button"
          onClick={() => {
            setError('');
            setProofMode('regenerate');
            setMode('proof');
          }}
        >
          Regenerate recovery codes
        </button>
        <button
          className="button button-quiet"
          type="button"
          onClick={() => {
            setError('');
            setProofMode('disable');
            setMode('proof');
          }}
        >
          Turn off MFA
        </button>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

function NotificationBell({ auth }) {
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const load = useCallback(async () => {
    try {
      const result = await auth.request('/notifications?page=1&limit=20');
      const next = result.notifications ?? [];
      setItems(next);
      setUnread(next.filter((item) => !item.readAt).length);
    } catch {
      /* Persistent records will be loaded again at the next refresh. */
    }
  }, [auth]);
  useEffect(() => {
    let socket;
    let active = true;
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 60000);
    void Promise.all([auth.getSocketAccessToken(), import('socket.io-client')])
      .then(([accessToken, socketClient]) => {
        if (!active || !accessToken) return;
        const { io } = socketClient;
        socket = io(
          import.meta.env.VITE_API_BASE_URL?.replace(/\/api\/v1\/?$/, '') || window.location.origin,
          {
            auth: async (callback) => callback({ accessToken: await auth.getSocketAccessToken() }),
            transports: ['websocket'],
          },
        );
        socket.on('notification:new', () => void load());
        socket.on('connect', () => void load());
      })
      .catch(() => {});
    return () => {
      active = false;
      window.clearInterval(timer);
      socket?.disconnect();
    };
  }, [auth, load]);
  async function markRead(item) {
    try {
      await auth.request(`/notifications/${item.id ?? item._id}/read`, {
        method: 'POST',
        body: {},
      });
      await load();
    } catch {
      /* Keep the stored notification visible until the API confirms the change. */
    }
  }
  return (
    <div className="notification-control">
      <button
        className="notification-trigger"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        Notifications{unread > 0 && <span className="notification-count">{unread}</span>}
      </button>
      {open && (
        <section className="notification-panel" aria-label="Notifications">
          <header>
            <strong>Notifications</strong>
            <button className="text-button" onClick={() => void load()}>
              Refresh
            </button>
          </header>
          {items.length ? (
            items.map((item) => (
              <button
                className={`notification-row${item.readAt ? '' : ' unread'}`}
                key={item.id ?? item._id}
                onClick={() => void markRead(item)}
              >
                <strong>{item.title}</strong>
                <small>{new Date(item.createdAt).toLocaleString()}</small>
              </button>
            ))
          ) : (
            <p>No notifications yet.</p>
          )}
        </section>
      )}
    </div>
  );
}

function Shell({ session, auth, onLogout, logoutBusy, logoutError, onWebLocksError }) {
  const [section, setSection] = useState('dashboard');
  const [relatedCompanyId, setRelatedCompanyId] = useState('');
  const [startRelatedCreate, setStartRelatedCreate] = useState(false);
  const [openLeadId, setOpenLeadId] = useState('');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const employee = session.user.role !== 'Admin';
  return (
    <div className={`app-shell${sidebarCollapsed ? ' sidebar-collapsed' : ''}`}>
      <aside className="app-sidebar">
        <Brand />
        <button
          className="sidebar-collapse-button"
          type="button"
          aria-label={sidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
          aria-expanded={!sidebarCollapsed}
          onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
        >
          <svg
            className="collapse-icon"
            viewBox="0 0 24 24"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m15 5-7 7 7 7" />
          </svg>
        </button>
        <nav aria-label="Main navigation">
          <div className="nav-group">
            <p className="nav-caption">Workspace</p>
            <NavigationItem
              icon="marketing"
              active={section === 'dashboard'}
              collapsed={sidebarCollapsed}
              onClick={() => setSection('dashboard')}
            >
              Dashboard
            </NavigationItem>
            <NavigationItem
              icon="activities"
              active={section === 'tasks'}
              collapsed={sidebarCollapsed}
              onClick={() => setSection('tasks')}
            >
              Tasks
            </NavigationItem>
            <NavigationItem
              icon="pipeline"
              active={section === 'reports'}
              collapsed={sidebarCollapsed}
              onClick={() => setSection('reports')}
            >
              Reports
            </NavigationItem>
            <NavigationItem
              icon="companies"
              active={section === 'companies'}
              collapsed={sidebarCollapsed}
              onClick={() => setSection('companies')}
            >
              Companies
            </NavigationItem>
            <NavigationItem
              icon="contacts"
              active={section === 'contacts'}
              collapsed={sidebarCollapsed}
              onClick={() => {
                setStartRelatedCreate(false);
                setSection('contacts');
              }}
            >
              Contacts
            </NavigationItem>
          </div>
          <div className="nav-group">
            <p className="nav-caption">Sales</p>
            {session.user.role !== 'Marketing Manager' && (
              <NavigationItem
                icon="leads"
                active={section === 'leads'}
                collapsed={sidebarCollapsed}
                onClick={() => {
                  setStartRelatedCreate(false);
                  setSection('leads');
                }}
              >
                Leads
              </NavigationItem>
            )}
            {['Admin', 'Sales Manager', 'Sales Representative'].includes(session.user.role) && (
              <NavigationItem
                icon="enquiries"
                active={section === 'enquiries'}
                collapsed={sidebarCollapsed}
                onClick={() => setSection('enquiries')}
              >
                Demo requests
              </NavigationItem>
            )}
            {session.user.role !== 'Marketing Manager' && (
              <NavigationItem
                icon="pipeline"
                active={section === 'pipeline'}
                collapsed={sidebarCollapsed}
                onClick={() => setSection('pipeline')}
              >
                Sales Pipeline
              </NavigationItem>
            )}
            {session.user.role !== 'Marketing Manager' && (
              <NavigationItem
                icon="activities"
                active={section === 'activities'}
                collapsed={sidebarCollapsed}
                onClick={() => setSection('activities')}
              >
                Activities
              </NavigationItem>
            )}
          </div>
          {(session.user.role === 'Admin' || session.user.role === 'Marketing Manager') && (
            <div className="nav-group">
              <p className="nav-caption">Marketing</p>
              <NavigationItem
                icon="marketing"
                active={section === 'marketing'}
                collapsed={sidebarCollapsed}
                onClick={() => setSection('marketing')}
              >
                Marketing overview
              </NavigationItem>
              <NavigationItem
                icon="campaigns"
                active={section === 'campaigns'}
                collapsed={sidebarCollapsed}
                onClick={() => setSection('campaigns')}
              >
                Campaigns
              </NavigationItem>
            </div>
          )}
          {(session.user.role === 'Admin' || employee) && (
            <div className="nav-group">
              <p className="nav-caption">Administration</p>
              {session.user.role === 'Admin' && (
                <NavigationItem
                  icon="employees"
                  active={section === 'employees'}
                  collapsed={sidebarCollapsed}
                  onClick={() => setSection('employees')}
                >
                  Employees
                </NavigationItem>
              )}
              {employee && (
                <NavigationItem
                  icon="security"
                  active={section === 'security'}
                  collapsed={sidebarCollapsed}
                  onClick={() => setSection('security')}
                >
                  Security
                </NavigationItem>
              )}
            </div>
          )}
        </nav>
        <div className="sidebar-account">
          <span className="account-avatar" aria-hidden="true">
            {session.user.email[0].toUpperCase()}
          </span>
          <span className="account-details">
            <strong>{session.user.email}</strong>
            <small>{session.user.role}</small>
          </span>
          <button
            className="icon-button"
            type="button"
            onClick={onLogout}
            aria-label="Sign out"
            disabled={logoutBusy}
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M10 17l5-5-5-5M15 12H3" />
              <path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6" />
            </svg>
          </button>
        </div>
      </aside>
      <main className="app-main">
        <header className="app-topbar">
          <div className="app-topbar-context" aria-label="Page context">
            <span>Workspace</span>
            <svg
              viewBox="0 0 20 20"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m7 4 6 6-6 6" />
            </svg>
            <strong>
              {section === 'security'
                ? 'Account security'
                : section === 'pipeline'
                  ? 'Sales Pipeline'
                  : `${section[0].toUpperCase()}${section.slice(1)}`}
            </strong>
          </div>
          <div className="topbar-user">
            <NotificationBell auth={auth} />
            <span className="topbar-avatar" aria-hidden="true">
              {session.user.email[0].toUpperCase()}
            </span>
            <span className="topbar-identity">{session.user.email}</span>
            <span className="role-pill">{session.user.role}</span>
          </div>
        </header>
        <div className="app-content">
          {logoutError && (
            <p className="form-error" role="alert">
              {logoutError}
            </p>
          )}
          <Suspense fallback={<p role="status">Loading workspace section…</p>}>
            {section === 'dashboard' ? (
              <DashboardPage auth={auth} role={session.user.role} />
            ) : section === 'reports' ? (
              <DashboardPage auth={auth} role={session.user.role} reports />
            ) : section === 'tasks' ? (
              <TasksPage auth={auth} user={session.user} />
            ) : null}
            {section === 'dashboard' ||
            section === 'reports' ||
            section === 'tasks' ? null : section === 'employees' &&
              session.user.role === 'Admin' ? (
              <EmployeesPage auth={auth} />
            ) : section === 'marketing' &&
              ['Admin', 'Marketing Manager'].includes(session.user.role) ? (
              <MarketingPage auth={auth} />
            ) : section === 'campaigns' &&
              ['Admin', 'Marketing Manager'].includes(session.user.role) ? (
              <CampaignsPage auth={auth} role={session.user.role} />
            ) : section === 'enquiries' &&
              ['Admin', 'Sales Manager', 'Sales Representative'].includes(session.user.role) ? (
              <DemoEnquiriesPage auth={auth} role={session.user.role} />
            ) : section === 'security' && employee ? (
              <section className="content-card security-card">
                <h1>Protect your account</h1>
                <EmployeeSecurity auth={auth} onWebLocksError={onWebLocksError} />
              </section>
            ) : section === 'contacts' || section === 'leads' ? (
              <RecordsPage
                kind={section}
                auth={auth}
                user={session.user}
                initialCompanyId={relatedCompanyId}
                startCreate={startRelatedCreate}
                openLeadId={section === 'leads' ? openLeadId : ''}
                onLeadOpened={() => setOpenLeadId('')}
              />
            ) : section === 'pipeline' && session.user.role !== 'Marketing Manager' ? (
              <SalesPipelinePage
                auth={auth}
                user={session.user}
                onOpenLead={(leadId) => {
                  setOpenLeadId(leadId);
                  setSection('leads');
                }}
                onCreateLead={() => {
                  setStartRelatedCreate(true);
                  setSection('leads');
                }}
              />
            ) : section === 'activities' && session.user.role !== 'Marketing Manager' ? (
              <ActivitiesPage auth={auth} user={session.user} />
            ) : (
              <CompaniesPage
                auth={auth}
                user={session.user}
                onNavigate={(destination, companyId, create) => {
                  setRelatedCompanyId(companyId);
                  setStartRelatedCreate(Boolean(create));
                  setSection(destination);
                }}
              />
            )}
          </Suspense>
        </div>
      </main>
    </div>
  );
}

export default function App() {
  const [status, setStatus] = useState('loading');
  const [session, setSession] = useState(null);
  const [auth, setAuth] = useState(null);
  const [startupError, setStartupError] = useState('');
  const [flow, setFlow] = useState('login');
  const [challenge, setChallenge] = useState(null);
  const [enrollment, setEnrollment] = useState(null);
  const [recoveryCodes, setRecoveryCodes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [logoutError, setLogoutError] = useState('');
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [activationToken, setActivationToken] = useState(
    () => new URLSearchParams(window.location.hash.slice(1)).get('activate') || '',
  );
  const [passwordResetToken, setPasswordResetToken] = useState(
    () => new URLSearchParams(window.location.hash.slice(1)).get('reset') || '',
  );
  const [resetNotice, setResetNotice] = useState('');
  const serviceRef = useRef(null);

  useEffect(() => {
    if (activationToken || passwordResetToken)
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }, [activationToken, passwordResetToken]);

  useEffect(() => {
    let active = true;
    let unsubscribe;
    let service;
    let closeOnPageHide;
    try {
      service = serviceRef.current;
      if (!service) {
        const coordinator = createAuthRefreshCoordinator({
          onAuthStateMessage: (type) => serviceRef.current?.handleAuthStateMessage(type),
        });
        service = createAuthService({ api: createAuthApi(), coordinator });
        serviceRef.current = service;
      }
      closeOnPageHide = () => service.close();
      window.addEventListener('pagehide', closeOnPageHide, { once: true });
      setAuth(service);
      unsubscribe = service.subscribe((next) => {
        if (active) {
          setSession(next);
          setStatus(next ? 'authenticated' : 'unauthenticated');
          if (!next) setRecoveryCodes(null);
        }
      });
      service
        .restore()
        .then((next) => {
          if (active) {
            setSession(next);
            setStatus(next ? 'authenticated' : 'unauthenticated');
            if (!next) setRecoveryCodes(null);
          }
        })
        .catch((error) => {
          if (active) {
            setStartupError(messageFor(error));
            setStatus('error');
          }
        });
    } catch (error) {
      setStartupError(messageFor(error));
      setStatus('error');
    }
    return () => {
      active = false;
      unsubscribe?.();
      if (closeOnPageHide) window.removeEventListener('pagehide', closeOnPageHide);
    };
  }, []);

  useEffect(() => {
    if (!auth || !session) return undefined;
    const delay = Math.max(0, session.expiresAt - Date.now() - 45 * 1000);
    const timer = window.setTimeout(
      () =>
        auth
          .refresh()
          .then((next) => {
            setSession(next);
            setStatus(next ? 'authenticated' : 'unauthenticated');
            if (!next) setRecoveryCodes(null);
          })
          .catch((error) => {
            setSession(null);
            setRecoveryCodes(null);
            setStartupError(messageFor(error));
            setStatus(error instanceof WebLocksUnavailableError ? 'error' : 'unauthenticated');
          }),
      delay,
    );
    return () => window.clearTimeout(timer);
  }, [auth, session]);

  async function submitLogin(email, password) {
    setBusy(true);
    setFormError('');
    setResetNotice('');
    setLogoutError('');
    try {
      const result = await auth.login(email, password);
      if (result.kind === 'adminEnrollment') {
        const setup = await auth.startAdminEnrollment(result.challengeToken);
        if (typeof setup?.challengeToken !== 'string' || !setup.secret || !setup.provisioningUri) {
          throw new Error('Unexpected Admin enrollment response.');
        }
        setChallenge(setup.challengeToken);
        setEnrollment(setup);
        setFlow('adminEnrollment');
      } else if (result.kind === 'mfaLogin') {
        setChallenge(result.challengeToken);
        setFlow('mfaLogin');
      } else {
        setSession(result.session);
        setStatus('authenticated');
      }
    } catch (error) {
      setFormError(messageFor(error));
    } finally {
      setBusy(false);
    }
  }

  async function verifyChallenge(code) {
    setBusy(true);
    setFormError('');
    try {
      if (flow === 'adminEnrollment') {
        const result = await auth.verifyAdminEnrollment(challenge, code);
        setRecoveryCodes(result.recoveryCodes);
        setSession(result.session);
        setStatus('authenticated');
        setEnrollment(null);
      } else {
        const next = await auth.verifyMfa(challenge, code);
        setSession(next);
        setStatus('authenticated');
      }
      setChallenge(null);
      setFlow('login');
    } catch (error) {
      setFormError(messageFor(error));
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setLogoutBusy(true);
    setLogoutError('');
    try {
      await auth.logout();
    } catch (error) {
      setLogoutError(messageFor(error));
    } finally {
      setRecoveryCodes(null);
      setChallenge(null);
      setEnrollment(null);
      setFlow('login');
      setSession(null);
      setStatus('unauthenticated');
      setLogoutBusy(false);
    }
  }

  async function finishPasswordReset() {
    if (session && auth) {
      try {
        await auth.logout();
      } catch {
        // Reset completion already revoked every session on the server.
      }
    }
    setPasswordResetToken('');
    setSession(null);
    setRecoveryCodes(null);
    setStatus('unauthenticated');
    setResetNotice('Password updated. Sign in with your new password.');
  }

  if (passwordResetToken)
    return (
      <AuthCard step="One-time password reset">
        <PasswordResetCompletion token={passwordResetToken} onComplete={finishPasswordReset} />
      </AuthCard>
    );
  if (status === 'loading') return <Loading />;
  if (status === 'error')
    return (
      <main className="auth-loading">
        <Brand />
        <h1>Secure sign-in unavailable</h1>
        <p role="alert">{startupError}</p>
        <button
          className="button button-primary"
          type="button"
          onClick={() => window.location.reload()}
        >
          Try again
        </button>
      </main>
    );
  if (recoveryCodes && status === 'authenticated' && session)
    return (
      <AuthCard step="One-time recovery codes">
        <Codes
          codes={recoveryCodes}
          title="Authenticator enabled"
          onContinue={() => setRecoveryCodes(null)}
        />
      </AuthCard>
    );
  if (status === 'authenticated' && session)
    return (
      <Shell
        session={session}
        auth={auth}
        onLogout={logout}
        logoutBusy={logoutBusy}
        logoutError={logoutError}
        onWebLocksError={(error) => {
          setStartupError(error);
          setStatus('error');
        }}
      />
    );
  if (flow === 'mfaLogin')
    return (
      <AuthCard step="Multi-factor authentication">
        <Challenge
          onSubmit={verifyChallenge}
          onBack={() => {
            setFlow('login');
            setChallenge(null);
            setFormError('');
          }}
          busy={busy}
          error={formError}
        />
      </AuthCard>
    );
  if (flow === 'adminEnrollment' && enrollment)
    return (
      <AuthCard step="Required administrator setup">
        <SetupForm
          enrollment={enrollment}
          onSubmit={verifyChallenge}
          busy={busy}
          error={formError}
          admin
        />
      </AuthCard>
    );
  if (activationToken)
    return (
      <AuthCard step="One-time employee invitation">
        <InvitationActivation token={activationToken} onComplete={() => setActivationToken('')} />
      </AuthCard>
    );
  return (
    <AuthCard>
      {logoutError && (
        <p className="form-error" role="alert">
          {logoutError}
        </p>
      )}
      <Login
        onSubmit={submitLogin}
        busy={busy}
        error={formError}
        disabled={!auth}
        notice={resetNotice}
      />
    </AuthCard>
  );
}
