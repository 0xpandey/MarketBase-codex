import { useCallback, useEffect, useMemo, useState } from 'react';
import ActivityTimeline from '../activities/ActivityTimeline.jsx';
import EmptyState from '../components/EmptyState.jsx';

const stages = ['New', 'Contacted', 'Qualified', 'Proposal', 'Negotiation', 'Converted', 'Lost'];
const messageFor = (error) =>
  error?.response?.data?.error?.message ?? error?.message ?? 'Unable to complete the request.';

export default function RecordsPage({
  kind,
  auth,
  user,
  initialCompanyId,
  startCreate,
  openLeadId,
  onLeadOpened,
}) {
  const isContact = kind === 'contacts';
  const [companies, setCompanies] = useState([]);
  const [items, setItems] = useState([]);
  const [selected, setSelected] = useState(null);
  const [mode, setMode] = useState('list');
  const [companyId, setCompanyId] = useState(initialCompanyId ?? '');
  const [search, setSearch] = useState('');
  const [archiveStatus, setArchiveStatus] = useState('active');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [relatedContacts, setRelatedContacts] = useState([]);
  const [representatives, setRepresentatives] = useState([]);
  const request = auth.request;
  const listPath = isContact ? `/companies/${companyId}/contacts` : '/leads';
  const load = useCallback(
    async (nextPage = 1) => {
      if (isContact && !companyId) {
        setItems([]);
        return;
      }
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({ page: String(nextPage), limit: '20' });
        if (isContact) params.set('archiveStatus', archiveStatus);
        if (search.trim()) params.set('search', search.trim());
        const data = await request(`${listPath}?${params}`);
        const rows = data?.contacts ?? data?.leads ?? [];
        setItems(rows);
        setPagination(data?.meta?.pagination ?? { total: rows.length, totalPages: 1 });
        setPage(nextPage);
      } catch (cause) {
        setError(messageFor(cause));
      } finally {
        setLoading(false);
      }
    },
    [request, isContact, companyId, search, listPath, archiveStatus],
  );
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
    if (startCreate) setMode('create');
  }, [startCreate]);
  useEffect(() => {
    if (kind !== 'leads' || !openLeadId) return;
    let active = true;
    request(`/leads/${openLeadId}`)
      .then((data) => {
        if (!active) return;
        const lead = data?.lead;
        if (lead) {
          setSelected(lead);
          setCompanyId(lead.companyId);
          setMode('detail');
        }
        onLeadOpened?.();
      })
      .catch((cause) => {
        if (active) setError(messageFor(cause));
      });
    return () => {
      active = false;
    };
  }, [kind, openLeadId, onLeadOpened, request]);
  useEffect(() => {
    load(1);
  }, [load]);
  useEffect(() => {
    if (user.role === 'Admin' || user.role === 'Sales Manager')
      request('/companies/sales-representatives')
        .then((data) => setRepresentatives(data.representatives ?? []))
        .catch(() => {});
  }, [request, user.role]);
  async function open(item) {
    setError('');
    try {
      const path = isContact ? `/contacts/${item._id}` : `/leads/${item._id}`;
      const data = await request(path);
      setSelected(data.contact ?? data.lead);
      setCompanyId((data.contact ?? data.lead).companyId);
      setMode('detail');
    } catch (cause) {
      setError(messageFor(cause));
    }
  }
  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      if (isContact) {
        const body = {
          name: values.name,
          email: values.email,
          phone: values.phone || undefined,
          title: values.title || undefined,
        };
        if (selected)
          await request(`/contacts/${selected._id}`, {
            method: 'PATCH',
            body: { ...body, expectedRevision: selected.revision },
          });
        else await request(`/companies/${companyId}/contacts`, { method: 'POST', body });
      } else {
        const body = {
          companyId: values.companyId,
          primaryContactId: values.primaryContactId,
          source: values.source,
          stage: values.stage || 'New',
          estimatedValue: values.estimatedValue || undefined,
          expectedCloseDate: values.expectedCloseDate || undefined,
        };
        if (selected) {
          delete body.stage;
          await request(`/leads/${selected._id}`, {
            method: 'PATCH',
            body: { ...body, expectedRevision: selected.revision },
          });
        } else await request('/leads', { method: 'POST', body });
      }
      setNotice('Record saved.');
      setMode('list');
      setSelected(null);
      await load(1);
    } catch (cause) {
      setError(messageFor(cause));
    } finally {
      setSaving(false);
    }
  }
  const loadContacts = useCallback(
    async (id) => {
      try {
        const data = await request(`/companies/${id}/contacts?limit=100`);
        setRelatedContacts(data.contacts ?? []);
      } catch (cause) {
        setError(messageFor(cause));
        setRelatedContacts([]);
      }
    },
    [request],
  );
  useEffect(() => {
    if (!isContact && (mode === 'create' || mode === 'edit')) loadContacts(companyId);
  }, [isContact, mode, companyId, loadContacts]);
  const canWrite = user.role !== 'Marketing Manager';
  const companyName = useMemo(() => new Map(companies.map((c) => [c._id, c.name])), [companies]);
  const detailFields = isContact
    ? [
        ['Email', selected?.email],
        ['Title', selected?.title],
        ['Phone', selected?.phone],
        ['Company', companyName.get(selected?.companyId) ?? 'Company record'],
        ['Created', selected?.createdAt ? new Date(selected.createdAt).toLocaleDateString() : null],
      ]
    : [
        ['Company', companyName.get(selected?.companyId) ?? 'Company record'],
        ['Lead source', selected?.source],
        ['Stage', selected?.stage],
        ['Owner', selected?.assignedRepId === user.id ? 'You' : 'Assigned representative'],
        ['Estimated value', selected?.estimatedValue],
        [
          'Expected close',
          selected?.expectedCloseDate
            ? new Date(selected.expectedCloseDate).toLocaleDateString()
            : null,
        ],
      ];
  return (
    <section className="companies-page records-page">
      <div className="page-heading">
        <div>
          <h1>{isContact ? 'Contacts' : 'Leads'}</h1>
          <p>
            {isContact
              ? 'People and business contact details by company.'
              : 'Track lead ownership, source and approved sales stages.'}
          </p>
        </div>
        {canWrite && mode === 'list' && (
          <button
            className="button button-primary"
            onClick={() => {
              setSelected(null);
              setError('');
              setMode('create');
            }}
          >
            Add {isContact ? 'contact' : 'lead'}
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
      {mode === 'detail' && selected ? (
        <section className="company-panel record-detail">
          <button className="text-button" onClick={() => setMode('list')}>
            ← All {kind}
          </button>
          <h2>{isContact ? selected.name : `${selected.source} lead`}</h2>
          {canWrite && (
            <button className="button button-secondary" onClick={() => setMode('edit')}>
              Edit
            </button>
          )}
          <dl className="company-facts">
            {detailFields.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{String(value ?? 'Not set')}</dd>
              </div>
            ))}
          </dl>
          {selected.history?.length > 0 && (
            <section className="history-section">
              <h3>Lead history</h3>
              <ol>
                {selected.history.map((entry) => (
                  <li key={entry._id}>
                    <strong>{entry.eventType}</strong>
                    <span>
                      {entry.previousValue} → {entry.newValue}; {entry.reason}
                    </span>
                    <time>{new Date(entry.createdAt).toLocaleString()}</time>
                  </li>
                ))}
              </ol>
            </section>
          )}
          {user.role !== 'Marketing Manager' && (
            <ActivityTimeline
              key={`record-timeline-${selected._id}`}
              auth={auth}
              path={`/${isContact ? 'contacts' : 'leads'}/${selected._id}/activities`}
            />
          )}
          {isContact && canWrite && (
            <div className="detail-actions">
              <button
                className="button button-secondary"
                onClick={async () => {
                  try {
                    const action = selected.archivedAt ? 'reactivation' : 'archive';
                    await request(`/contacts/${selected._id}/${action}`, {
                      method: 'POST',
                      body: { expectedRevision: selected.revision },
                    });
                    setNotice(selected.archivedAt ? 'Contact reactivated.' : 'Contact archived.');
                    setMode('list');
                    await load(1);
                  } catch (cause) {
                    setError(messageFor(cause));
                  }
                }}
              >
                {selected.archivedAt ? 'Reactivate contact' : 'Archive contact'}
              </button>
            </div>
          )}
          {isContact &&
            (user.role === 'Admin' || user.role === 'Sales Manager') &&
            !selected.archivedAt && (
              <form
                className="company-form"
                onSubmit={async (event) => {
                  event.preventDefault();
                  const values = Object.fromEntries(new FormData(event.currentTarget));
                  try {
                    await request(`/contacts/${selected._id}/transfers`, {
                      method: 'POST',
                      body: {
                        companyId: values.companyId,
                        reason: values.reason,
                        expectedRevision: selected.revision,
                      },
                    });
                    setNotice('Contact transferred.');
                    setMode('list');
                    await load(1);
                  } catch (cause) {
                    setError(messageFor(cause));
                  }
                }}
              >
                <h3>Transfer contact</h3>
                <label>
                  New company
                  <select name="companyId" required>
                    {companies
                      .filter(
                        (company) => company._id !== selected.companyId && !company.archivedAt,
                      )
                      .map((company) => (
                        <option key={company._id} value={company._id}>
                          {company.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Reason
                  <input name="reason" required maxLength="500" />
                </label>
                <button className="button button-secondary">Transfer</button>
              </form>
            )}
          {!isContact && (user.role === 'Admin' || user.role === 'Sales Manager') && (
            <form
              className="company-form"
              onSubmit={async (e) => {
                e.preventDefault();
                const values = Object.fromEntries(new FormData(e.currentTarget));
                try {
                  await request(`/leads/${selected._id}/reassignments`, {
                    method: 'POST',
                    body: {
                      assignedRepId: values.assignedRepId,
                      reason: values.reason,
                      expectedRevision: selected.revision,
                    },
                  });
                  await open(selected);
                  setNotice('Lead reassigned.');
                } catch (cause) {
                  setError(messageFor(cause));
                }
              }}
            >
              <label>
                Reassign to
                <select name="assignedRepId" required>
                  {representatives
                    .filter((rep) => rep.id !== selected.assignedRepId)
                    .map((rep) => (
                      <option key={rep.id} value={rep.id}>
                        {rep.email}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Reason
                <input name="reason" required maxLength="500" />
              </label>
              <button className="button button-secondary">Reassign lead</button>
            </form>
          )}
          {!isContact && canWrite && (
            <form
              className="company-form"
              onSubmit={async (e) => {
                e.preventDefault();
                const data = Object.fromEntries(new FormData(e.currentTarget));
                try {
                  await request(`/leads/${selected._id}/stage-transitions`, {
                    method: 'POST',
                    body: {
                      stage: data.stage,
                      reason: data.reason,
                      expectedRevision: selected.revision,
                    },
                  });
                  await open(selected);
                  setNotice('Lead stage updated.');
                } catch (cause) {
                  setError(messageFor(cause));
                }
              }}
            >
              <label>
                Change stage
                <select name="stage" defaultValue={selected.stage}>
                  {stages.map((stage) => (
                    <option key={stage}>{stage}</option>
                  ))}
                </select>
              </label>
              <label>
                Reason
                <input name="reason" required maxLength="500" />
              </label>
              <button className="button button-secondary">Update stage</button>
            </form>
          )}
        </section>
      ) : mode === 'create' || mode === 'edit' ? (
        <section className="company-panel">
          <h2>
            {selected ? 'Edit' : 'New'} {isContact ? 'contact' : 'lead'}
          </h2>
          <form className="company-form" onSubmit={submit}>
            {isContact ? (
              <>
                <label>
                  Company
                  <select
                    value={companyId}
                    onChange={(e) => setCompanyId(e.target.value)}
                    disabled={Boolean(selected)}
                    required
                  >
                    {companies.map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Name
                  <input name="name" required maxLength="200" defaultValue={selected?.name ?? ''} />
                </label>
                <label>
                  Email
                  <input
                    name="email"
                    type="email"
                    required
                    maxLength="320"
                    defaultValue={selected?.email ?? ''}
                  />
                </label>
                <label>
                  Phone
                  <input name="phone" maxLength="50" defaultValue={selected?.phone ?? ''} />
                </label>
                <label>
                  Title
                  <input name="title" maxLength="100" defaultValue={selected?.title ?? ''} />
                </label>
              </>
            ) : (
              <>
                <label>
                  Company
                  <select
                    name="companyId"
                    value={companyId}
                    onChange={(e) => {
                      setCompanyId(e.target.value);
                      loadContacts(e.target.value);
                    }}
                    required
                  >
                    {companies.map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Primary contact
                  <select
                    name="primaryContactId"
                    defaultValue={selected?.primaryContactId}
                    required
                  >
                    {relatedContacts.map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.name} · {c.email}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Lead source
                  <input
                    name="source"
                    required
                    maxLength="100"
                    defaultValue={selected?.source ?? ''}
                  />
                </label>
                {!selected && (
                  <label>
                    Stage
                    <select name="stage" defaultValue={selected?.stage ?? 'New'}>
                      {stages.map((stage) => (
                        <option key={stage}>{stage}</option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  Estimated value
                  <input
                    name="estimatedValue"
                    type="number"
                    min="0"
                    step="0.01"
                    defaultValue={selected?.estimatedValue ?? ''}
                  />
                </label>
                <label>
                  Expected close date
                  <input
                    name="expectedCloseDate"
                    type="date"
                    defaultValue={selected?.expectedCloseDate?.slice(0, 10) ?? ''}
                  />
                </label>
              </>
            )}
            <div className="company-form-actions">
              <button className="button button-primary" disabled={saving}>
                {saving ? 'Saving…' : 'Save'}
              </button>
              <button
                className="button button-secondary"
                type="button"
                onClick={() => setMode('list')}
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      ) : (
        <>
          <div className="company-toolbar">
            {isContact && (
              <label>
                Company
                <select value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
                  {companies.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Search
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isContact ? 'Name or email' : 'Lead source'}
              />
            </label>
            {isContact && user.role !== 'Marketing Manager' && (
              <label>
                Records
                <select
                  value={archiveStatus}
                  onChange={(event) => setArchiveStatus(event.target.value)}
                >
                  <option value="active">Active</option>
                  <option value="archived">Archived</option>
                  <option value="all">All</option>
                </select>
              </label>
            )}
            <button className="button button-secondary" onClick={() => load(1)}>
              Search
            </button>
          </div>
          <div className="company-table-wrap">
            <table className="company-table">
              <thead>
                <tr>
                  {isContact ? (
                    <>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Title</th>
                      <th>Phone</th>
                    </>
                  ) : (
                    <>
                      <th>Company</th>
                      <th>Source</th>
                      <th>Stage</th>
                      <th>Owner</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item._id}>
                    {isContact ? (
                      <>
                        <td>
                          <button className="table-link" onClick={() => open(item)}>
                            {item.name}
                          </button>
                        </td>
                        <td>{item.email}</td>
                        <td>{item.title || '—'}</td>
                        <td>{item.phone || '—'}</td>
                      </>
                    ) : (
                      <>
                        <td>
                          <button className="table-link" onClick={() => open(item)}>
                            {companyName.get(item.companyId) || item.companyId}
                          </button>
                        </td>
                        <td>{item.source}</td>
                        <td>{item.stage}</td>
                        <td>
                          {item.assignedRepId === user.id ? 'You' : 'Assigned representative'}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {loading && (
              <p className="company-state" role="status">
                Loading {kind}…
              </p>
            )}
            {!loading && !error && !items.length && (
              <EmptyState
                title={
                  isContact && !companyId ? 'Choose an accessible company.' : `No ${kind} found.`
                }
                description={
                  isContact && !companyId
                    ? 'Select a company to view its authorized contacts.'
                    : `Adjust your search or filters${canWrite ? `, or add a ${isContact ? 'contact' : 'lead'}` : ''}.`
                }
              />
            )}
          </div>
          <div className="pagination">
            <span>
              {pagination.total ?? 0} {kind}
            </span>
            <button disabled={page <= 1 || loading} onClick={() => load(page - 1)}>
              Previous
            </button>
            <span>
              Page {page} of {pagination.totalPages || 1}
            </span>
            <button
              disabled={page >= (pagination.totalPages || 1) || loading}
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
