import { useCallback, useEffect, useState } from 'react';

function rangeFor(days) {
  const to = new Date();
  const from = new Date(to.getTime() - days * 86400000);
  return { from: from.toISOString(), to: to.toISOString() };
}

function Metric({ label, value, detail }) {
  return (
    <div className="dashboard-metric">
      <span>{label}</span>
      <strong>{value ?? '—'}</strong>
      {detail && <small>{detail}</small>}
    </div>
  );
}

function Distribution({ title, rows = [] }) {
  return (
    <section className="dashboard-section">
      <h2>{title}</h2>
      {rows.length ? (
        <ul className="dashboard-list">
          {rows.map((row) => (
            <li key={row.label ?? row._id}>
              <span>{row.label ?? row._id ?? 'Unknown'}</span>
              <strong>{row.count}</strong>
            </li>
          ))}
        </ul>
      ) : (
        <p className="dashboard-empty">No records for this view.</p>
      )}
    </section>
  );
}

export default function DashboardPage({ auth, role, reports = false }) {
  const [range, setRange] = useState(30);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState(null);
  const load = useCallback(async () => {
    setError('');
    try {
      const period = rangeFor(range);
      const response = await auth.request(
        `/dashboard?from=${encodeURIComponent(period.from)}&to=${encodeURIComponent(period.to)}`,
      );
      setData(response.dashboard);
      setUpdatedAt(new Date());
    } catch {
      setError('Dashboard data could not be loaded. Check your connection and retry.');
    } finally {
      setLoading(false);
    }
  }, [auth, range]);

  useEffect(() => {
    setLoading(true);
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 60000);
    return () => window.clearInterval(timer);
  }, [load]);

  const state = data?.currentState ?? {};
  const period = data?.periodActivity ?? {};
  const heading = reports
    ? 'Reports'
    : role === 'Marketing Manager'
      ? 'Marketing overview'
      : 'Dashboard';
  if (loading && !data) {
    return (
      <section className="dashboard-page">
        <h1>{heading}</h1>
        <p role="status">Loading your authorized workspace data…</p>
      </section>
    );
  }

  return (
    <section className="dashboard-page">
      <header className="page-heading dashboard-heading">
        <div>
          <h1>{heading}</h1>
          <p>
            {reports
              ? 'Current-state totals and activity recorded during the selected period.'
              : 'A current view of your authorized work and customer activity.'}
          </p>
        </div>
        <div className="dashboard-controls">
          <label htmlFor="dashboard-range">Activity period</label>
          <select
            id="dashboard-range"
            value={range}
            onChange={(event) => setRange(Number(event.target.value))}
          >
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </select>
          <button
            className="button button-secondary"
            onClick={() => {
              setLoading(true);
              void load();
            }}
          >
            Refresh
          </button>
        </div>
      </header>
      {error && (
        <p className="form-error" role="alert">
          {error}{' '}
          <button
            className="text-button"
            onClick={() => {
              setLoading(true);
              void load();
            }}
          >
            Retry
          </button>
        </p>
      )}
      <div className="dashboard-updated">
        {updatedAt ? `Updated ${updatedAt.toLocaleTimeString()}` : 'Waiting for data'} · Current
        state is not a historical snapshot.
      </div>
      <div className="dashboard-metrics">
        <Metric
          label="Companies"
          value={state.companies?.total}
          detail="Current accessible records"
        />
        {state.contacts && (
          <Metric
            label="Contacts"
            value={state.contacts.total}
            detail="Current accessible records"
          />
        )}
        {state.leads && (
          <Metric
            label="Leads"
            value={state.leads.total}
            detail={`${period.leadsCreated?.current ?? 0} created in period`}
          />
        )}
        <Metric
          label="Open tasks"
          value={
            (state.tasks?.byStatus?.['To Do'] ?? 0) + (state.tasks?.byStatus?.['In Progress'] ?? 0)
          }
          detail={`${state.tasks?.overdue ?? 0} overdue`}
        />
        {state.buyingIntent && (
          <Metric
            label="High intent accounts"
            value={state.buyingIntent.highIntent}
            detail="Based on remaining eligible engagement"
          />
        )}
        {state.campaigns && (
          <Metric
            label="Campaigns"
            value={Object.values(state.campaigns.campaigns ?? {}).reduce(
              (sum, count) => sum + count,
              0,
            )}
            detail={`${state.enquiries?.totalEnquiries ?? 0} retained enquiries`}
          />
        )}
        {state.employees && (
          <Metric
            label="Employees"
            value={state.employees.total}
            detail="Current account overview"
          />
        )}
      </div>
      <div className="dashboard-columns">
        {state.leads && <Distribution title="Lead stages" rows={state.leads.byStage} />}
        {state.leads && <Distribution title="Lead sources" rows={state.leads.bySource} />}
        {state.tasks && (
          <Distribution
            title="Tasks by status"
            rows={Object.entries(state.tasks.byStatus ?? {}).map(([label, count]) => ({
              label,
              count,
            }))}
          />
        )}
        {state.buyingIntent && (
          <Distribution title="Buying intent" rows={state.buyingIntent.distribution} />
        )}
        {state.campaigns && (
          <Distribution
            title="Campaigns by status"
            rows={Object.entries(state.campaigns.campaigns ?? {}).map(([label, count]) => ({
              label,
              count,
            }))}
          />
        )}
        {state.campaigns && (
          <Distribution
            title="Campaign members by status"
            rows={Object.entries(state.campaigns.members ?? {}).map(([label, count]) => ({
              label,
              count,
            }))}
          />
        )}
        {state.leads?.workload && (
          <Distribution
            title="Lead workload"
            rows={state.leads.workload.map((row) => ({
              label: row.assignee?.email ?? 'Inactive employee',
              count: row.count,
            }))}
          />
        )}
        {state.tasks?.workload && (
          <Distribution
            title="Task workload"
            rows={state.tasks.workload.map((row) => ({
              label: row.assignee?.email ?? 'Inactive employee',
              count: row.openTasks,
            }))}
          />
        )}
        {period.websiteEngagement && (
          <Distribution
            title="Website activity in period"
            rows={Object.entries(period.websiteEngagement)
              .filter(([, value]) => typeof value === 'number')
              .map(([label, count]) => ({
                label: label.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`),
                count,
              }))}
          />
        )}
      </div>
      {loading && (
        <p className="dashboard-updated" role="status">
          Refreshing data…
        </p>
      )}
    </section>
  );
}
