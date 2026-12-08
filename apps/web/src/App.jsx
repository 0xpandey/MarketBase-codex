import { useEffect, useRef, useState } from 'react';
import { AuthApiError, createAuthApi } from './auth/authApi.js';
import { createAuthService } from './auth/authService.js';
import CompaniesPage from './companies/CompaniesPage.jsx';
import RecordsPage from './records/RecordsPage.jsx';
import EmployeesPage from './employees/EmployeesPage.jsx';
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
        M
      </span>
      <span>MarketPulse</span>
    </div>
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
            <p className="kicker">Sales and marketing workspace</p>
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
          <p className="kicker">{step}</p>
          {children}
        </div>
        <p className="auth-footnote">MarketPulse · Secure employee access</p>
      </section>
    </main>
  );
}

function Login({ onSubmit, busy, error, disabled }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  return (
    <>
      <h2>Welcome back</h2>
      <p className="form-intro">Use your employee credentials to continue.</p>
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
        ✓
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

function Shell({ session, auth, onLogout, logoutBusy, logoutError, onWebLocksError }) {
  const [section, setSection] = useState('companies');
  const [relatedCompanyId, setRelatedCompanyId] = useState('');
  const [startRelatedCreate, setStartRelatedCreate] = useState(false);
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
          {sidebarCollapsed ? '»' : '«'}
        </button>
        <p className="nav-caption">Workspace</p>
        <nav aria-label="Main navigation">
          <button
            className={`nav-item${section === 'companies' ? ' active' : ''}`}
            type="button"
            onClick={() => setSection('companies')}
          >
            <span aria-hidden="true">▦</span> Companies
          </button>
          <button
            className={`nav-item${section === 'contacts' ? ' active' : ''}`}
            type="button"
            onClick={() => {
              setStartRelatedCreate(false);
              setSection('contacts');
            }}
          >
            Contacts
          </button>
          {session.user.role !== 'Marketing Manager' && (
            <button
              className={`nav-item${section === 'leads' ? ' active' : ''}`}
              type="button"
              onClick={() => {
                setStartRelatedCreate(false);
                setSection('leads');
              }}
            >
              Leads
            </button>
          )}
          {session.user.role === 'Admin' && (
            <button
              className={`nav-item${section === 'employees' ? ' active' : ''}`}
              type="button"
              onClick={() => setSection('employees')}
            >
              Employees
            </button>
          )}
          {employee && (
            <button
              className={`nav-item${section === 'security' ? ' active' : ''}`}
              type="button"
              onClick={() => setSection('security')}
            >
              <span aria-hidden="true">◇</span> Security
            </button>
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
            ↗
          </button>
        </div>
      </aside>
      <main className="app-main">
        <header className="app-topbar">
          <p>
            {section === 'security'
              ? 'Account security'
              : `Workspace / ${section[0].toUpperCase()}${section.slice(1)}`}
          </p>
          <div className="topbar-user">
            <span>{session.user.email}</span>
            <span className="role-pill">{session.user.role}</span>
          </div>
        </header>
        <div className="app-content">
          {logoutError && (
            <p className="form-error" role="alert">
              {logoutError}
            </p>
          )}
          {section === 'employees' && session.user.role === 'Admin' ? (
            <EmployeesPage auth={auth} />
          ) : section === 'security' && employee ? (
            <section className="content-card security-card">
              <p className="kicker">ACCOUNT SECURITY</p>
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
            />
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
  const serviceRef = useRef(null);

  useEffect(() => {
    if (activationToken)
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }, [activationToken]);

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
      <Login onSubmit={submitLogin} busy={busy} error={formError} disabled={!auth} />
    </AuthCard>
  );
}
