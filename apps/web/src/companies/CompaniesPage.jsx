import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthApiError } from '../auth/authApi.js';
import { createCompaniesApi } from './companiesApi.js';
import ActivityTimeline from '../activities/ActivityTimeline.jsx';
import EmptyState from '../components/EmptyState.jsx';

const blank = {
  name: '',
  website: '',
  industry: '',
  status: 'Prospect',
  size: '',
  country: '',
};
const managerRoles = ['Admin', 'Sales Manager'];
const salesRoles = [...managerRoles, 'Sales Representative'];

function apiMessage(error) {
  if (error instanceof AuthApiError && error.code === 'VERSION_CONFLICT')
    return 'This company changed since it was opened. Reload the record and try again.';
  if (error instanceof AuthApiError && error.code === 'DUPLICATE_COMPANY_CANDIDATES')
    return 'A similar company already exists. Review the possible matches before continuing.';
  if (error instanceof AuthApiError && error.status === 403)
    return 'You do not have access to this action.';
  if (error instanceof AuthApiError && error.code === 'INVALID_REQUEST')
    return 'Check the company fields and correct any invalid values.';
  return 'The request could not be completed. Please try again.';
}

function CompanyForm({ company, representatives, canAssign, onSave, onCancel }) {
  const [form, setForm] = useState(() => ({
    ...blank,
    ...(company ?? {}),
    country: company?.location?.country ?? '',
    state: company?.location?.state ?? '',
    city: company?.location?.city ?? '',
    size: company?.size ?? '',
    assignedRepId: company?.assignedRepId ?? '',
    expectedRevision: company?.revision,
  }));
  const set = (key, value) => setForm((old) => ({ ...old, [key]: value }));
  return (
    <form
      className="company-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(form);
      }}
    >
      <label>
        Company name
        <input
          required
          maxLength="200"
          value={form.name}
          onChange={(e) => set('name', e.target.value)}
        />
      </label>
      <label>
        Website
        <input
          type="url"
          value={form.website ?? ''}
          onChange={(e) => set('website', e.target.value)}
          placeholder="https://example.com"
        />
      </label>
      <label>
        Industry
        <input value={form.industry ?? ''} onChange={(e) => set('industry', e.target.value)} />
      </label>
      <label>
        Status
        <select value={form.status} onChange={(e) => set('status', e.target.value)}>
          <option>Prospect</option>
          <option>Customer</option>
          <option>Inactive</option>
        </select>
      </label>
      <label>
        Company size
        <select value={form.size} onChange={(e) => set('size', e.target.value)}>
          <option value="">Select size</option>
          <option>Small</option>
          <option>Medium</option>
          <option>Large</option>
          <option>Enterprise</option>
        </select>
      </label>
      <label>
        Country
        <input value={form.country} onChange={(e) => set('country', e.target.value)} />
      </label>
      <label>
        State
        <input value={form.state} onChange={(e) => set('state', e.target.value)} />
      </label>
      <label>
        City
        <input value={form.city} onChange={(e) => set('city', e.target.value)} />
      </label>
      {canAssign && (
        <label>
          Sales representative
          <select
            required={canAssign}
            value={form.assignedRepId}
            onChange={(e) => set('assignedRepId', e.target.value)}
          >
            <option value="">Select representative</option>
            {representatives.map((rep) => (
              <option key={rep.id} value={rep.id}>
                {rep.email}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="company-form-actions">
        <button className="button button-primary" type="submit">
          Save company
        </button>
        <button className="button button-secondary" type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function AssignmentForm({ company, representatives, onSave, onCancel }) {
  const [assignedRepId, setAssignedRepId] = useState(company.assignedRepId);
  const [reason, setReason] = useState('');
  return (
    <form
      className="company-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ assignedRepId, reason });
      }}
    >
      <label>
        Sales representative
        <select
          required
          value={assignedRepId}
          onChange={(event) => setAssignedRepId(event.target.value)}
        >
          {representatives.map((rep) => (
            <option key={rep.id} value={rep.id}>
              {rep.email}
            </option>
          ))}
        </select>
      </label>
      <label>
        Reason for reassignment
        <input
          required
          minLength="1"
          maxLength="500"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      <div className="company-form-actions">
        <button className="button button-primary" type="submit">
          Reassign company
        </button>
        <button className="button button-secondary" type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export default function CompaniesPage({ auth, user, onNavigate }) {
  const api = useMemo(() => createCompaniesApi({ request: auth.request }), [auth]);
  const canManage = managerRoles.includes(user.role);
  const canSell = salesRoles.includes(user.role);
  const [companies, setCompanies] = useState([]);
  const [representatives, setRepresentatives] = useState([]);
  const [history, setHistory] = useState([]);
  const [relatedContacts, setRelatedContacts] = useState([]);
  const [relatedLeads, setRelatedLeads] = useState([]);
  const [buyingIntent, setBuyingIntent] = useState(null);
  const [buyingIntentLoading, setBuyingIntentLoading] = useState(false);
  const [selected, setSelected] = useState(null);
  const [mode, setMode] = useState('list');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [size, setSize] = useState('');
  const [industry, setIndustry] = useState('');
  const [country, setCountry] = useState('');
  const [assignedRepId, setAssignedRepId] = useState('');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState('desc');
  const [archiveStatus, setArchiveStatus] = useState('active');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, pages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [duplicateCandidates, setDuplicateCandidates] = useState([]);
  const [saving, setSaving] = useState(false);

  const loadList = useCallback(
    async (nextPage) => {
      setLoading(true);
      setError('');
      try {
        const data = await api.list({
          search: search.trim() || undefined,
          status: status || undefined,
          size: size || undefined,
          industry: industry.trim() || undefined,
          country: country.trim() || undefined,
          assignedRepId: assignedRepId || undefined,
          sortBy,
          sortOrder,
          archiveStatus,
          page: nextPage,
          limit: 20,
        });
        const meta = data?.meta?.pagination ?? { total: 0, totalPages: 1 };
        setCompanies(data?.companies ?? []);
        setPagination({ ...meta, pages: meta.totalPages ?? 1 });
        setPage(nextPage);
      } catch (cause) {
        setError(apiMessage(cause));
      } finally {
        setLoading(false);
      }
    },
    [api, search, status, size, industry, country, assignedRepId, sortBy, sortOrder, archiveStatus],
  );
  useEffect(() => {
    loadList(1);
  }, [loadList]);
  useEffect(() => {
    if (canManage)
      api
        .representatives()
        .then((data) => setRepresentatives(data?.representatives ?? []))
        .catch(() => {});
  }, [canManage, api]);
  async function openCompany(id) {
    setError('');
    setLoading(true);
    try {
      const data = await api.detail(id);
      const company = data.company;
      setSelected(company);
      setMode('detail');
      setBuyingIntentLoading(true);
      const intentData = await auth
        .request(`/companies/${id}/buying-intent`)
        .catch(() => ({ intent: null }));
      setBuyingIntent(intentData.intent ?? null);
      setBuyingIntentLoading(false);
      const contactsData = await auth
        .request(`/companies/${id}/contacts?limit=100`)
        .catch(() => ({ contacts: [] }));
      setRelatedContacts(contactsData.contacts ?? []);
      if (user.role !== 'Marketing Manager') {
        const leadsData = await auth
          .request(`/leads?companyId=${id}&limit=100`)
          .catch(() => ({ leads: [] }));
        setRelatedLeads(leadsData.leads ?? []);
      } else setRelatedLeads([]);
      if (user.role !== 'Marketing Manager') {
        const [ownership, lifecycle] = await Promise.all([
          api.history(id),
          api.lifecycleHistory(id),
        ]);
        setHistory(
          [...(ownership?.history ?? []), ...(lifecycle?.history ?? [])].sort(
            (left, right) => new Date(left.createdAt) - new Date(right.createdAt),
          ),
        );
      } else setHistory([]);
    } catch (cause) {
      setError(apiMessage(cause));
    } finally {
      setBuyingIntentLoading(false);
      setLoading(false);
    }
  }
  async function save(form) {
    setSaving(true);
    setError('');
    setDuplicateCandidates([]);
    try {
      const { country, state, city, expectedRevision, assignedRepId, ...fields } = form;
      if (!fields.size) delete fields.size;
      const body = { ...fields, location: { country, state, city } };
      if (selected) body.expectedRevision = expectedRevision;
      const result = selected
        ? await api.update(selected._id, body)
        : await api.create(
            canManage ? { ...body, assignedRepId: assignedRepId || undefined } : body,
          );
      setSelected(result.company);
      setMode('detail');
      await openCompany((result.company ?? selected)._id);
      await loadList(1);
    } catch (cause) {
      setError(apiMessage(cause));
      setDuplicateCandidates(cause?.data?.candidates ?? []);
    } finally {
      setSaving(false);
    }
  }
  async function lifecycle(action) {
    if (
      !selected ||
      !window.confirm(
        action === 'archive'
          ? `Archive ${selected.name}? It will leave active company lists, while its profile and history remain available to authorized users. You can reactivate it later.`
          : `Reactivate ${selected.name}? It will return to active company lists with its existing profile and history.`,
      )
    )
      return;
    try {
      const data = await api[action](selected._id, selected.revision);
      setSelected(data.company);
      await openCompany(selected._id);
      await loadList(1);
    } catch (cause) {
      setError(apiMessage(cause));
    }
  }
  async function reassign(input) {
    setSaving(true);
    setError('');
    try {
      const result = await api.reassign(selected._id, {
        ...input,
        expectedRevision: selected.revision,
      });
      setSelected(result.company);
      setMode('detail');
      await openCompany(selected._id);
      await loadList(1);
    } catch (cause) {
      setError(apiMessage(cause));
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="companies-page">
      <div className="page-heading">
        <div>
          <h1>Companies</h1>
          <p>Manage company profiles and ownership across your workspace.</p>
        </div>
        {canSell && (
          <button
            className="button button-primary"
            onClick={() => {
              setSelected(null);
              setMode('create');
              setError('');
            }}
          >
            Add company
          </button>
        )}
      </div>
      {error && (
        <p className="company-error" role="alert">
          {error}
        </p>
      )}
      {duplicateCandidates.length > 0 && (
        <ul className="duplicate-candidates" aria-label="Possible duplicate companies">
          {duplicateCandidates.map((candidate) => (
            <li key={candidate._id}>
              <span>
                <strong>{candidate.name}</strong> · {candidate.industry || 'Industry not set'} ·{' '}
                {candidate.status}
              </span>
              <button className="text-button" onClick={() => openCompany(candidate._id)}>
                View company
              </button>
            </li>
          ))}
        </ul>
      )}
      {mode === 'create' || mode === 'edit' ? (
        <section className="company-panel">
          <h2>{mode === 'create' ? 'New company' : 'Edit company'}</h2>
          <CompanyForm
            company={mode === 'edit' ? selected : null}
            representatives={representatives}
            canAssign={canManage && mode === 'create'}
            onSave={save}
            onCancel={() => setMode(selected ? 'detail' : 'list')}
          />
          <p>{saving ? 'Saving…' : ''}</p>
        </section>
      ) : mode === 'reassign' && selected ? (
        <section className="company-panel">
          <h2>Reassign {selected.name}</h2>
          <AssignmentForm
            company={selected}
            representatives={representatives.filter((rep) => rep.id !== selected.assignedRepId)}
            onSave={reassign}
            onCancel={() => setMode('detail')}
          />
          <p>{saving ? 'Saving…' : ''}</p>
        </section>
      ) : mode === 'detail' && selected ? (
        <section className="company-panel company-detail">
          <button
            className="text-button"
            onClick={() => {
              setMode('list');
              setSelected(null);
            }}
          >
            ← All companies
          </button>
          <div className="detail-heading">
            <div>
              <h2>
                {selected.name}{' '}
                {selected.archivedAt && <span className="status-badge archived">Archived</span>}
              </h2>
              <p>{selected.website || 'No website added'}</p>
            </div>
            <div className="detail-actions">
              {canSell && !selected.archivedAt && (
                <button className="button button-secondary" onClick={() => setMode('edit')}>
                  Edit
                </button>
              )}
              {canManage && !selected.archivedAt && (
                <button className="button button-secondary" onClick={() => setMode('reassign')}>
                  Reassign
                </button>
              )}
              {canManage && (
                <button
                  className="button button-secondary"
                  onClick={() => lifecycle(selected.archivedAt ? 'reactivate' : 'archive')}
                >
                  {selected.archivedAt ? 'Reactivate' : 'Archive'}
                </button>
              )}
            </div>
          </div>
          <dl className="company-facts">
            <div>
              <dt>Industry</dt>
              <dd>{selected.industry || '—'}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>{selected.status}</dd>
            </div>
            <div>
              <dt>Size</dt>
              <dd>{selected.size}</dd>
            </div>
            <div>
              <dt>Country</dt>
              <dd>{selected.location?.country || '—'}</dd>
            </div>
            <div>
              <dt>Representative</dt>
              <dd>
                {user.role === 'Sales Representative' && selected.assignedRepId === user.id
                  ? 'You'
                  : representatives.find((rep) => rep.id === selected.assignedRepId)?.email ||
                    'Assigned representative'}
              </dd>
            </div>
            <div>
              <dt>Revision</dt>
              <dd>{selected.revision}</dd>
            </div>
          </dl>
          <section className="history-section buying-intent-section">
            <div className="detail-heading">
              <div>
                <h3>Website buying intent</h3>
                <p>Calculated from consented website signals. Manual sales activity is excluded.</p>
              </div>
              {buyingIntent?.known && (
                <span className={`intent-pill intent-${buyingIntent.classification.toLowerCase()}`}>
                  {buyingIntent.classification} · {buyingIntent.score}/100
                </span>
              )}
            </div>
            {buyingIntentLoading ? (
              <p>Loading buying intent…</p>
            ) : buyingIntent?.known ? (
              <ul className="buying-intent-evidence">
                {buyingIntent.evidence.map((signal) => (
                  <li key={`${signal.type}-${signal.occurredAt}`}>
                    <strong>{signal.type}</strong>
                    <span>+{signal.points}</span>
                    <time>{new Date(signal.occurredAt).toLocaleDateString()}</time>
                  </li>
                ))}
              </ul>
            ) : (
              <p>
                {buyingIntent
                  ? 'Unknown · No consented website signals are associated with this company.'
                  : 'Buying intent is unavailable for this company.'}
              </p>
            )}
            {buyingIntent?.known && (
              <p className="buying-intent-explanation">
                Signals: Homepage +5, Product page +10, Pricing page +20, Brochure download +15,
                Contact form +30, and Repeat visit +10 per distinct visitor session. Scores cap at
                100.
              </p>
            )}
          </section>
          <section className="history-section related-records">
            <div className="detail-heading">
              <h3>Contacts ({relatedContacts.length})</h3>
              <button
                className="button button-secondary"
                onClick={() => onNavigate?.('contacts', selected._id, true)}
              >
                Add contact
              </button>
            </div>
            {relatedContacts.length ? (
              <ul>
                {relatedContacts.map((contact) => (
                  <li key={contact._id}>
                    <strong>{contact.name}</strong>
                    <span>{contact.email}</span>
                    <span>{contact.title || '—'}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No contacts linked to this company.</p>
            )}
          </section>
          {user.role !== 'Marketing Manager' && (
            <section className="history-section related-records">
              <div className="detail-heading">
                <h3>Leads ({relatedLeads.length})</h3>
                <button
                  className="button button-secondary"
                  onClick={() => onNavigate?.('leads', selected._id, true)}
                >
                  Add lead
                </button>
              </div>
              {relatedLeads.length ? (
                <ul>
                  {relatedLeads.map((lead) => (
                    <li key={lead._id}>
                      <strong>{lead.source}</strong>
                      <span>{lead.stage}</span>
                      <span>
                        {lead.expectedCloseDate
                          ? new Date(lead.expectedCloseDate).toLocaleDateString()
                          : 'Close date not set'}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No leads linked to this company.</p>
              )}
            </section>
          )}
          {user.role !== 'Marketing Manager' && (
            <section className="history-section">
              <ActivityTimeline
                key={`company-timeline-${selected._id}`}
                auth={auth}
                path={`/companies/${selected._id}/activities`}
              />
            </section>
          )}
          {user.role !== 'Marketing Manager' && (
            <section className="history-section">
              <h3>Company history</h3>
              {history.length ? (
                <ol>
                  {history.map((event) => (
                    <li key={event._id}>
                      <strong>{event.eventType}</strong>
                      <span>
                        {event.reason ||
                          (event.eventType === 'INITIAL_ASSIGNMENT'
                            ? 'Initial ownership assignment'
                            : event.performedBy?.role
                              ? `Performed by ${event.performedBy.role}`
                              : 'Lifecycle update')}
                      </span>
                      <time>{new Date(event.createdAt).toLocaleString()}</time>
                    </li>
                  ))}
                </ol>
              ) : (
                <p>No ownership history available.</p>
              )}
            </section>
          )}
        </section>
      ) : (
        <>
          <div className="company-toolbar">
            <label className="search-field">
              Search companies
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Company or website"
              />
            </label>
            <label>
              Status
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">All statuses</option>
                <option>Prospect</option>
                <option>Customer</option>
                <option>Inactive</option>
              </select>
            </label>
            <label>
              Size
              <select value={size} onChange={(e) => setSize(e.target.value)}>
                <option value="">All sizes</option>
                <option>Small</option>
                <option>Medium</option>
                <option>Large</option>
              </select>
            </label>
            <label>
              Industry
              <input
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                placeholder="Industry"
              />
            </label>
            <label>
              Country
              <input
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="Country"
              />
            </label>
            <label>
              Sort by
              <select value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
                <option value="createdAt">Created date</option>
                <option value="name">Company name</option>
                <option value="status">Status</option>
                <option value="size">Size</option>
                <option value="industry">Industry</option>
              </select>
            </label>
            <label>
              Direction
              <select value={sortOrder} onChange={(event) => setSortOrder(event.target.value)}>
                <option value="asc">Ascending</option>
                <option value="desc">Descending</option>
              </select>
            </label>
            {canManage && (
              <label>
                Representative
                <select value={assignedRepId} onChange={(e) => setAssignedRepId(e.target.value)}>
                  <option value="">All representatives</option>
                  {representatives.map((rep) => (
                    <option key={rep.id} value={rep.id}>
                      {rep.email}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Records
              <select value={archiveStatus} onChange={(e) => setArchiveStatus(e.target.value)}>
                <option value="active">Active</option>
                {canManage && (
                  <>
                    <option value="archived">Archived</option>
                    <option value="all">All records</option>
                  </>
                )}
              </select>
            </label>
          </div>
          <div className="company-table-wrap">
            <table className="company-table">
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Industry</th>
                  <th>Status</th>
                  <th>Size</th>
                  <th>Country</th>
                  <th>Representative</th>
                </tr>
              </thead>
              <tbody>
                {companies.map((company) => (
                  <tr key={company._id}>
                    <td>
                      <button className="table-link" onClick={() => openCompany(company._id)}>
                        {company.name}
                      </button>
                      <small>{company.website}</small>
                    </td>
                    <td>{company.industry || '—'}</td>
                    <td>
                      <span className="status-badge">{company.status}</span>
                    </td>
                    <td>{company.size}</td>
                    <td>{company.location?.country || '—'}</td>
                    <td>
                      {user.role === 'Sales Representative' && company.assignedRepId === user.id
                        ? 'You'
                        : representatives.find((rep) => rep.id === company.assignedRepId)?.email ||
                          '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {loading && (
              <p className="company-state" role="status">
                Loading companies…
              </p>
            )}
            {!loading && !error && companies.length === 0 && (
              <EmptyState
                title="No companies found."
                description="Adjust the filters or add a company to start building your account list."
              />
            )}
          </div>
          <div className="pagination">
            <span>{pagination.total ?? 0} companies</span>
            <button disabled={page <= 1 || loading} onClick={() => loadList(page - 1)}>
              Previous
            </button>
            <span>
              Page {page} of {pagination.pages ?? 1}
            </span>
            <button
              disabled={page >= (pagination.pages ?? 1) || loading}
              onClick={() => loadList(page + 1)}
            >
              Next
            </button>
          </div>
        </>
      )}
    </section>
  );
}
