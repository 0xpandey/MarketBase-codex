import { useCallback, useEffect, useState } from 'react';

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

  return (
    <section className="content-card">
      <p className="kicker">WORKSPACE ADMINISTRATION</p>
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
        <div className="setup-secret">
          <span>One-time activation link (share securely)</span>
          <code>{`${window.location.origin}${window.location.pathname}#activate=${encodeURIComponent(invitation.invitationToken)}`}</code>
          <small>
            Expires {new Date(invitation.expiresAt).toLocaleString()} · This link is shown only now.
          </small>
        </div>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <h2>Employee directory</h2>
      {loading ? (
        <p role="status">Loading employees…</p>
      ) : error && employees.length === 0 ? (
        <button className="text-button" type="button" onClick={() => void load()}>
          Retry loading employees
        </button>
      ) : employees.length === 0 ? (
        <p>No employees found.</p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Account status</th>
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
