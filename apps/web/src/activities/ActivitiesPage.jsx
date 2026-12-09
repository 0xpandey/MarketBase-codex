import { useCallback, useEffect, useState } from 'react';
import EmptyState from '../components/EmptyState.jsx';

const messageFor = (error) =>
  error?.response?.data?.error?.message ?? error?.message ?? 'Unable to complete the request.';
const dateInput = (value) => {
  if (!value) return '';
  const date = new Date(value);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
};

export default function ActivitiesPage({ auth, user }) {
  const request = auth.request;
  const [activities, setActivities] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [representatives, setRepresentatives] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [leads, setLeads] = useState([]);
  const [companyId, setCompanyId] = useState('');
  const [filters, setFilters] = useState({ bucket: 'upcoming', type: '', search: '' });
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 0 });
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);
  const [mode, setMode] = useState('list');
  const [activityType, setActivityType] = useState('Task');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(
    async (nextPage = 1) => {
      setLoading(true);
      setError('');
      try {
        const query = new URLSearchParams({
          page: String(nextPage),
          limit: '20',
          bucket: filters.bucket,
        });
        if (filters.type) query.set('type', filters.type);
        if (filters.search.trim()) query.set('search', filters.search.trim());
        const data = await request(`/activities?${query}`);
        setActivities(data?.activities ?? []);
        setPagination(data?.meta?.pagination ?? { page: nextPage, total: 0, totalPages: 0 });
        setPage(nextPage);
      } catch (cause) {
        setError(messageFor(cause));
      } finally {
        setLoading(false);
      }
    },
    [request, filters],
  );
  useEffect(() => {
    load(1);
  }, [load]);
  useEffect(() => {
    request('/companies?page=1&limit=100')
      .then((data) => {
        const rows = data?.companies ?? [];
        setCompanies(rows);
        if (!companyId && rows[0]) setCompanyId(rows[0]._id);
      })
      .catch((cause) => setError(messageFor(cause)));
  }, [request, companyId]);
  useEffect(() => {
    if (user.role === 'Admin' || user.role === 'Sales Manager')
      request('/companies/sales-representatives')
        .then((data) => setRepresentatives(data?.representatives ?? []))
        .catch((cause) => setError(messageFor(cause)));
  }, [request, user.role]);
  useEffect(() => {
    if (!companyId) {
      setContacts([]);
      setLeads([]);
      return;
    }
    Promise.all([
      request(`/companies/${companyId}/contacts?limit=100`),
      request(`/leads?companyId=${companyId}&limit=100`),
    ])
      .then(([contactData, leadData]) => {
        setContacts(contactData?.contacts ?? []);
        setLeads(leadData?.leads ?? []);
      })
      .catch((cause) => setError(messageFor(cause)));
  }, [companyId, request]);
  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    const values = Object.fromEntries(new FormData(event.currentTarget));
    const body = editing
      ? {
          expectedRevision: editing.revision,
          title: values.title,
          description: values.description,
          dueAt: values.dueAt ? new Date(values.dueAt).toISOString() : null,
        }
      : {
          companyId: values.companyId,
          contactId: values.contactId || undefined,
          leadId: values.leadId || undefined,
          responsibleUserId: canAssign ? values.responsibleUserId || undefined : undefined,
          type: values.type,
          title: values.title,
          description: values.description,
          dueAt: values.type === 'Task' ? new Date(values.dueAt).toISOString() : undefined,
          occurredAt: values.occurredAt ? new Date(values.occurredAt).toISOString() : undefined,
        };
    try {
      await request(editing ? `/activities/${editing._id}` : '/activities', {
        method: editing ? 'PATCH' : 'POST',
        body,
      });
      setNotice(editing ? 'Follow-up updated.' : 'Activity recorded.');
      setEditing(null);
      setMode('list');
      await load(1);
    } catch (cause) {
      setError(messageFor(cause));
    } finally {
      setSaving(false);
    }
  }
  async function transition(item, action) {
    setError('');
    setNotice('');
    try {
      await request(`/activities/${item._id}/${action}`, {
        method: 'POST',
        body: { expectedRevision: item.revision },
      });
      setNotice(action === 'completion' ? 'Follow-up completed.' : 'Follow-up cancelled.');
      await load(page);
    } catch (cause) {
      setError(messageFor(cause));
    }
  }
  const canAssign = user.role === 'Admin' || user.role === 'Sales Manager';
  return (
    <section className="companies-page activities-page">
      <div className="page-heading">
        <div>
          <h1>Activities</h1>
          <p>Calls, meetings, emails, notes and follow-up tasks.</p>
        </div>
        {mode === 'list' && (
          <button
            className="button button-primary"
            onClick={() => {
              setEditing(null);
              setMode('create');
            }}
          >
            Record activity
          </button>
        )}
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
      {mode !== 'list' ? (
        <section className="company-panel">
          <h2>{editing ? 'Edit follow-up' : 'Record activity'}</h2>
          <form className="company-form" onSubmit={save}>
            {!editing && (
              <>
                <label>
                  Company
                  <select
                    name="companyId"
                    value={companyId}
                    onChange={(event) => setCompanyId(event.target.value)}
                    required
                  >
                    {companies.map((row) => (
                      <option key={row._id} value={row._id}>
                        {row.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Contact (optional)
                  <select name="contactId">
                    <option value="">No contact</option>
                    {contacts.map((row) => (
                      <option key={row._id} value={row._id}>
                        {row.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Lead (optional)
                  <select name="leadId">
                    <option value="">No lead</option>
                    {leads.map((row) => (
                      <option key={row._id} value={row._id}>
                        {row.source} · {row.stage}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Type
                  <select
                    name="type"
                    value={activityType}
                    onChange={(event) => setActivityType(event.target.value)}
                  >
                    <option>Task</option>
                    <option>Call</option>
                    <option>Meeting</option>
                    <option>Email</option>
                    <option>Note</option>
                  </select>
                </label>
              </>
            )}
            {canAssign && !editing && (
              <label>
                Responsible representative
                <select name="responsibleUserId">
                  <option value="">Company representative</option>
                  {representatives.map((rep) => (
                    <option key={rep.id} value={rep.id}>
                      {rep.email}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Title
              <input name="title" required maxLength="200" defaultValue={editing?.title ?? ''} />
            </label>
            <label>
              Description
              <textarea
                name="description"
                maxLength="5000"
                defaultValue={editing?.description ?? ''}
              />
            </label>
            {!editing && (
              <label>
                Occurred at (optional)
                <input type="datetime-local" name="occurredAt" />
              </label>
            )}
            {(editing?.type === 'Task' || (!editing && activityType === 'Task')) && (
              <label>
                Due date and time
                <input
                  type="datetime-local"
                  name="dueAt"
                  required
                  defaultValue={dateInput(editing?.dueAt)}
                />
              </label>
            )}
            {!editing && (
              <p className="form-hint">
                {canAssign
                  ? 'You can select another active representative or use the company representative.'
                  : 'This activity will be assigned to you.'}
              </p>
            )}
            <div className="company-form-actions">
              <button className="button button-primary" disabled={saving}>
                {saving ? 'Saving…' : 'Save activity'}
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => {
                  setMode('list');
                  setEditing(null);
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      ) : (
        <>
          <div className="company-toolbar">
            <label>
              View
              <select
                value={filters.bucket}
                onChange={(event) =>
                  setFilters((value) => ({ ...value, bucket: event.target.value }))
                }
              >
                <option value="upcoming">Upcoming</option>
                <option value="overdue">Overdue</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </label>
            <label>
              Type
              <select
                value={filters.type}
                onChange={(event) =>
                  setFilters((value) => ({ ...value, type: event.target.value }))
                }
              >
                <option value="">All types</option>
                {['Call', 'Meeting', 'Email', 'Note', 'Task'].map((type) => (
                  <option key={type}>{type}</option>
                ))}
              </select>
            </label>
            <label>
              Search
              <input
                type="search"
                value={filters.search}
                onChange={(event) =>
                  setFilters((value) => ({ ...value, search: event.target.value }))
                }
                placeholder="Title or description"
              />
            </label>
            <button className="button button-secondary" onClick={() => load(1)}>
              Search
            </button>
          </div>
          <div className="activity-list">
            {activities.map((item) => (
              <article className="activity-row" key={item._id}>
                <div>
                  <span className="kicker">
                    {item.type} · {item.status}
                  </span>
                  <h2>{item.title}</h2>
                  {item.description && <p>{item.description}</p>}
                  <small>
                    {item.dueAt
                      ? `Due ${new Date(item.dueAt).toLocaleString()}`
                      : `Logged ${new Date(item.occurredAt).toLocaleString()}`}
                    {item.status === 'Pending' && item.dueAt && new Date(item.dueAt) < new Date()
                      ? ' · Overdue'
                      : ''}
                  </small>
                </div>
                {item.status === 'Pending' && (
                  <div className="activity-actions">
                    <button
                      className="button button-secondary"
                      onClick={() => {
                        setEditing(item);
                        setMode('edit');
                      }}
                    >
                      Edit
                    </button>
                    <button
                      className="button button-secondary"
                      onClick={() => transition(item, 'completion')}
                    >
                      Complete
                    </button>
                    <button
                      className="text-button"
                      onClick={() => transition(item, 'cancellation')}
                    >
                      Cancel task
                    </button>
                  </div>
                )}
              </article>
            ))}
            {loading && (
              <p className="company-state" role="status">
                Loading activities…
              </p>
            )}
            {!loading && !error && !activities.length && (
              <EmptyState
                title="No activities in this view."
                description="Try another status or type, or record an activity to keep the next step visible."
              />
            )}
          </div>
          <div className="pagination">
            <span>{pagination.total} activities</span>
            <button disabled={page <= 1 || loading} onClick={() => load(page - 1)}>
              Previous
            </button>
            <span>
              Page {page} of {pagination.totalPages || 1}
            </span>
            <button
              disabled={page >= pagination.totalPages || loading}
              onClick={() => load(page + 1)}
            >
              Next
            </button>
          </div>
        </>
      )}
    </section>
  );
}
