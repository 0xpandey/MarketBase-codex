import { useCallback, useEffect, useState } from 'react';
import EmptyState from '../components/EmptyState.jsx';

const ROLES = ['Sales Manager', 'Sales Representative', 'Marketing Manager'];

export default function EmployeesPage({ auth }) {
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState(ROLES[1]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [invitation, setInvitation] = useState(null);
  const [passwordReset, setPasswordReset] = useState(null);
  const [resettingUserId, setResettingUserId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await auth.request('/users');
      setEmployees(result?.employees ?? []);
    } catch {
      setError('Employee records could not be loaded. Try again.');
    } finally {
      setLoading(false);
    }
  }, [auth]);

  useEffect(() => {
    void load();
  }, [load]);

  async function invite(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    setInvitation(null);
    setPasswordReset(null);
    try {
      const result = await auth.request('/users', {
        method: 'POST',
        body: { email: email.trim(), role },
      });
      setInvitation(result);
      setNotice(`Invitation created for ${result.user.email}.`);
      setEmail('');
      await load();
    } catch (cause) {
      setError(
        cause?.status === 409
          ? 'This email already has an account or pending invitation.'
          : 'Invitation could not be created. Check the details and try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function createPasswordReset(employee) {
    setResettingUserId(employee.id);
    setError('');
    setNotice('');
    setInvitation(null);
    setPasswordReset(null);
    try {
      const result = await auth.request(`/users/${employee.id}/password-resets`, {
        method: 'POST',
        body: {},
      });
      setPasswordReset({ ...result, employee });
      setNotice(`Password reset link created for ${employee.email}.`);
    } catch (cause) {
      setError(
        cause?.code === 'PASSWORD_RESET_UNAVAILABLE'
          ? 'A reset link is unavailable for this account.'
          : 'Password reset link could not be created. Try again.',
      );
    } finally {
      setResettingUserId('');
    }
  }

  return (
    <section className="content-card">
      <h1>Employees</h1>
      <p className="form-intro">
        Invite employees to activate their accounts through a one-time invitation.
      </p>
      <form className="form-stack employee-invite-form" onSubmit={invite}>
        <label className="field" htmlFor="employee-email">
          <span>Work email</span>
          <input
            id="employee-email"
            type="email"
            maxLength={254}
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            disabled={busy}
          />
        </label>
        <label className="field" htmlFor="employee-role">
          <span>Role</span>
          <select
            id="employee-role"
            value={role}
            onChange={(event) => setRole(event.target.value)}
            disabled={busy}
          >
            {ROLES.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        <button className="button button-primary" type="submit" disabled={busy}>
          {busy ? 'Creating invitation…' : 'Invite employee'}
        </button>
      </form>
      {notice && (
        <p role="status" className="form-success">
          {notice}
        </p>
      )}
      {invitation?.invitationToken && (
        <div className="one-time-link">
          <span>One-time activation link (share securely)</span>
          <code>{`${window.location.origin}${window.location.pathname}#activate=${encodeURIComponent(invitation.invitationToken)}`}</code>
          <small>
            Expires {new Date(invitation.expiresAt).toLocaleString()} · This link is shown only now.
          </small>
        </div>
      )}
      {passwordReset?.resetToken && (
        <div className="one-time-link">
          <span>Password reset link for {passwordReset.employee.email} (share securely)</span>
          <code>{`${window.location.origin}${window.location.pathname}#reset=${encodeURIComponent(passwordReset.resetToken)}`}</code>
          <small>
            Expires {new Date(passwordReset.expiresAt).toLocaleString()} · This one-time link is
            shown only now. Creating another link replaces it.
          </small>
        </div>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="section-heading employee-directory-heading">
        <div>
          <h2>Employee directory</h2>
          <p>Manage account access and issue one-time reset links for active employees.</p>
        </div>
      </div>
      {loading ? (
        <p role="status">Loading employees…</p>
      ) : error && employees.length === 0 ? (
        <button className="text-button" type="button" onClick={() => void load()}>
          Retry loading employees
        </button>
      ) : employees.length === 0 ? (
        <EmptyState
          title="No employees found."
          description="Invite a teammate to give them access to the workspace."
        />
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Account status</th>
                <th>Account actions</th>
              </tr>
            </thead>
            <tbody>
              {employees.map((employee) => (
                <tr key={employee.id}>
                  <td>{employee.name || employee.email}</td>
                  <td>{employee.email}</td>
                  <td>{employee.role}</td>
                  <td>
                    {employee.status === 'pendingActivation'
                      ? 'Pending activation'
                      : employee.status}
                  </td>
                  <td>
                    {employee.status === 'active' && (
                      <button
                        className="button button-tertiary button-small"
                        type="button"
                        disabled={Boolean(resettingUserId)}
                        onClick={() => void createPasswordReset(employee)}
                      >
                        {resettingUserId === employee.id ? 'Creating link…' : 'Reset password'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
