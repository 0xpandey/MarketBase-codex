import { useCallback, useEffect, useMemo, useState } from 'react';
import EmptyState from '../components/EmptyState.jsx';

const stages = ['New', 'Contacted', 'Qualified', 'Proposal', 'Negotiation', 'Converted', 'Lost'];
const messageFor = (error) =>
  error?.response?.data?.error?.message ?? error?.message ?? 'Unable to load the sales pipeline.';

export default function SalesPipelinePage({ auth, user, onOpenLead, onCreateLead }) {
  const request = auth.request;
  const [columns, setColumns] = useState(() =>
    Object.fromEntries(stages.map((stage) => [stage, { items: [], total: 0, page: 0 }])),
  );
  const [companies, setCompanies] = useState([]);
  const [representatives, setRepresentatives] = useState([]);
  const [search, setSearch] = useState('');
  const [owner, setOwner] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyLead, setBusyLead] = useState('');
  const companyNames = useMemo(
    () => new Map(companies.map((company) => [company._id, company.name])),
    [companies],
  );
  const loadColumn = useCallback(
    async (stage, page = 1, append = false) => {
      const params = new URLSearchParams({ stage, page: String(page), limit: '100' });
      if (search.trim()) params.set('search', search.trim());
      if (owner) params.set('assignedRepId', owner);
      const data = await request(`/leads?${params}`);
      const rows = data?.leads ?? [];
      const pagination = data?.meta?.pagination ?? {};
      setColumns((current) => ({
        ...current,
        [stage]: {
          items: append ? [...current[stage].items, ...rows] : rows,
          total: pagination.total ?? rows.length,
          page,
        },
      }));
    },
    [request, search, owner],
  );
  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      await Promise.all(stages.map((stage) => loadColumn(stage)));
    } catch (cause) {
      setError(messageFor(cause));
    } finally {
      setLoading(false);
    }
  }, [loadColumn]);
  useEffect(() => {
    reload();
  }, [reload]);
  useEffect(() => {
    request('/companies?page=1&limit=100')
      .then((data) => setCompanies(data?.companies ?? []))
      .catch(() => {});
    if (user.role === 'Admin' || user.role === 'Sales Manager') {
      request('/companies/sales-representatives')
        .then((data) => setRepresentatives(data?.representatives ?? []))
        .catch(() => {});
    }
  }, [request, user.role]);
  async function transition(event, lead) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    if (values.stage === lead.stage) return;
    setBusyLead(lead._id);
    setError('');
    setNotice('');
    try {
      await request(`/leads/${lead._id}/stage-transitions`, {
        method: 'POST',
        body: { stage: values.stage, reason: values.reason, expectedRevision: lead.revision },
      });
      setNotice('Lead stage updated.');
      await reload();
    } catch (cause) {
      setError(messageFor(cause));
    } finally {
      setBusyLead('');
    }
  }
  return (
    <section className="pipeline-page">
      <div className="page-heading">
        <div>
          <h1>Sales Pipeline</h1>
          <p>Track each opportunity from first contact through close.</p>
        </div>
        <button className="button button-primary" type="button" onClick={onCreateLead}>
          Add lead
        </button>
      </div>
      {error && (
        <p className="company-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="success-note" role="status">
          {notice}
        </p>
      )}
      <div className="company-toolbar pipeline-toolbar">
        <label>
          Search leads
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') reload();
            }}
            placeholder="Search by lead source"
          />
        </label>
        {(user.role === 'Admin' || user.role === 'Sales Manager') && (
          <label>
            Representative
            <select value={owner} onChange={(event) => setOwner(event.target.value)}>
              <option value="">All representatives</option>
              {representatives.map((rep) => (
                <option key={rep.id} value={rep.id}>
                  {rep.email}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          className="button button-secondary"
          type="button"
          onClick={reload}
          disabled={loading}
        >
          Refresh
        </button>
      </div>
      {loading && (
        <p className="company-state" role="status">
          Loading sales pipeline…
        </p>
      )}
      {!loading && !error && (
        <div
          className="pipeline-board"
          role="region"
          aria-label="Lead pipeline by stage"
          tabIndex="0"
        >
          {stages.map((stage) => {
            const column = columns[stage];
            return (
              <section
                className="pipeline-column"
                key={stage}
                aria-labelledby={`pipeline-${stage}`}
              >
                <header>
                  <h2 id={`pipeline-${stage}`}>{stage}</h2>
                  <span className="pipeline-count" aria-label={`${column.total} leads`}>
                    {column.total}
                  </span>
                </header>
                <div className="pipeline-cards">
                  {!column.items.length && (
                    <EmptyState
                      compact
                      title="No leads in this stage."
                      description="Leads appear here when they enter this stage."
                    />
                  )}
                  {column.items.map((lead) => (
                    <article className="pipeline-card" key={lead._id}>
                      <button
                        className="table-link"
                        type="button"
                        onClick={() => onOpenLead(lead._id)}
                      >
                        {companyNames.get(lead.companyId) ?? 'Company record'}
                      </button>
                      <p>{lead.source}</p>
                      {lead.expectedCloseDate && (
                        <small>
                          Expected close {new Date(lead.expectedCloseDate).toLocaleDateString()}
                        </small>
                      )}
                      <details className="pipeline-transition-disclosure">
                        <summary>Change stage</summary>
                        <form
                          className="pipeline-transition"
                          onSubmit={(event) => transition(event, lead)}
                        >
                          <label>
                            Move to
                            <select
                              name="stage"
                              defaultValue={stage}
                              disabled={
                                stage === 'Converted' || stage === 'Lost' || busyLead === lead._id
                              }
                            >
                              {stages.map((value) => (
                                <option key={value}>{value}</option>
                              ))}
                            </select>
                          </label>
                          <label>
                            Reason
                            <input
                              name="reason"
                              required
                              maxLength="500"
                              disabled={
                                stage === 'Converted' || stage === 'Lost' || busyLead === lead._id
                              }
                            />
                          </label>
                          <button
                            className="button button-secondary"
                            disabled={
                              stage === 'Converted' || stage === 'Lost' || busyLead === lead._id
                            }
                          >
                            {busyLead === lead._id ? 'Saving…' : 'Update stage'}
                          </button>
                        </form>
                      </details>
                    </article>
                  ))}
                  {column.items.length < column.total && (
                    <button
                      className="text-button"
                      type="button"
                      onClick={() => loadColumn(stage, column.page + 1, true)}
                    >
                      Load more leads
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </section>
  );
}
