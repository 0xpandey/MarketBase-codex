import { useCallback, useEffect, useMemo, useState } from 'react';
import './demoEnquiries.css';

function safeDate(value) {
  return value ? new Date(value).toLocaleString() : '—';
}

export default function DemoEnquiriesPage({ auth, role }) {
  const canReview = ['Admin', 'Sales Manager'].includes(role);
  const [items, setItems] = useState([]);
  const [selected, setSelected] = useState(null);
  const [companies, setCompanies] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [companyId, setCompanyId] = useState('');
  const [contactId, setContactId] = useState('');
  const [note, setNote] = useState('');
  const [state, setState] = useState('loading');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(async () => {
    setState('loading');
    setError('');
    try {
      const [list, companyList] = await Promise.all([
        auth.request('/demo-enquiries?page=1&limit=100'),
        canReview
          ? auth.request('/companies?page=1&limit=100')
          : Promise.resolve({ companies: [] }),
      ]);
      setItems(list.enquiries || []);
      setCompanies(companyList.companies || []);
      setState('ready');
    } catch {
      setError('Demo requests could not be loaded. Check your access and try again.');
      setState('error');
    }
  }, [auth, canReview]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!companyId) {
      setContacts([]);
      setContactId('');
      return;
    }
    auth
      .request(`/companies/${companyId}/contacts?limit=100`)
      .then((result) => setContacts(result.contacts || []))
      .catch(() => {
        setContacts([]);
        setContactId('');
      });
  }, [auth, companyId]);
  async function open(item) {
    setError('');
    setNotice('');
    setSelected(item);
    setNote('');
    setCompanyId('');
    setContactId('');
    try {
      const result = await auth.request(`/demo-enquiries/${item.id}`);
      const enquiry = result.enquiry;
      setSelected(enquiry);
      const candidate = enquiry.candidates?.companies?.[0];
      if (candidate) setCompanyId(candidate.id);
    } catch {
      setError('This demo request is unavailable or outside your current record access.');
    }
  }
  async function associate(event) {
    event.preventDefault();
    if (!selected || !companyId) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await auth.request(`/demo-enquiries/${selected.id}/association`, {
        method: 'POST',
        body: {
          expectedRevision: selected.revision,
          companyId,
          ...(contactId ? { contactId } : {}),
          verificationNote: note.trim(),
        },
      });
      setSelected(result.enquiry);
      setNotice('The verified demo request has been associated. No lead was created.');
      setNote('');
      await load();
    } catch (requestError) {
      setError(
        requestError?.status === 409
          ? 'This enquiry changed in another session. Refresh it before trying again.'
          : 'The association could not be saved. Verify the company and contact, then try again.',
      );
    } finally {
      setBusy(false);
    }
  }
  const options = useMemo(() => {
    const candidates = selected?.candidates?.companies || [];
    return [
      ...candidates,
      ...companies.filter(
        (company) => !candidates.some((candidate) => candidate.id === company._id),
      ),
    ];
  }, [selected, companies]);
  return (
    <section className="enquiry-page">
      <header className="enquiry-heading">
        <div>
          <p className="market-kicker">Customer interest</p>
          <h1>Demo requests</h1>
          <p>Review personalized product walkthrough enquiries. Tracking consent is optional.</p>
        </div>
        <button className="button button-secondary" type="button" onClick={() => void load()}>
          Refresh
        </button>
      </header>
      {error && (
        <p className="enquiry-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="enquiry-success" role="status">
          {notice}
        </p>
      )}
      <div className="enquiry-layout">
        <section className="enquiry-panel">
          <div className="enquiry-panel-title">
            <h2>Requests</h2>
            <span>{items.length}</span>
          </div>
          {state === 'loading' ? (
            <p className="enquiry-state">Loading demo requests…</p>
          ) : state === 'error' ? (
            <p className="enquiry-state">Requests could not be loaded.</p>
          ) : items.length ? (
            <ul className="enquiry-list">
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className={`enquiry-choice${selected?.id === item.id ? ' selected' : ''}`}
                    onClick={() => void open(item)}
                  >
                    <strong>{item.name}</strong>
                    <span>
                      {item.companyName} · {safeDate(item.createdAt)}
                    </span>
                    <small>
                      {item.companyId ? 'Associated with a company' : 'Needs employee review'}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="enquiry-state">No demo requests yet.</p>
          )}
        </section>
        <section className="enquiry-panel enquiry-detail">
          {!selected ? (
            <div className="enquiry-empty">
              <h2>Select a request</h2>
              <p>Customer details and review actions will appear here.</p>
            </div>
          ) : (
            <>
              <div className="enquiry-panel-title">
                <div>
                  <p className="market-kicker">Received {safeDate(selected.createdAt)}</p>
                  <h2>{selected.name}</h2>
                </div>
                <span className={`enquiry-status${selected.companyId ? ' associated' : ''}`}>
                  {selected.companyId ? 'Associated' : 'Review needed'}
                </span>
              </div>
              <dl className="enquiry-fields">
                <div>
                  <dt>Business email</dt>
                  <dd>
                    <a href={`mailto:${selected.businessEmail}`}>{selected.businessEmail}</a>
                  </dd>
                </div>
                <div>
                  <dt>Company entered</dt>
                  <dd>{selected.companyName}</dd>
                </div>
                <div>
                  <dt>Phone</dt>
                  <dd>{selected.phone || 'Not provided'}</dd>
                </div>
                <div>
                  <dt>Tracking choice</dt>
                  <dd>
                    {selected.trackingConsent
                      ? 'Opted in to optional website analytics'
                      : 'No optional analytics consent'}
                  </dd>
                </div>
                <div className="message-field">
                  <dt>Message</dt>
                  <dd>{selected.message || 'No message provided'}</dd>
                </div>
                {selected.companyId && (
                  <div>
                    <dt>Associated company</dt>
                    <dd>
                      {companies.find((company) => company._id === selected.companyId)?.name ||
                        selected.companyId}
                    </dd>
                  </div>
                )}
              </dl>
              {canReview && !selected.companyId && (
                <form className="association-form" onSubmit={associate}>
                  <h3>Verify and associate</h3>
                  <p>
                    Candidate matches are suggestions only. Confirm the business before linking
                    records.
                  </p>
                  <label>
                    Company
                    <select
                      required
                      value={companyId}
                      onChange={(event) => {
                        setCompanyId(event.target.value);
                        setContactId('');
                      }}
                    >
                      <option value="">Select verified company</option>
                      {options.map((company) => (
                        <option key={company.id || company._id} value={company.id || company._id}>
                          {company.name}
                          {company.website ? ` — ${company.website}` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Contact <span className="optional">Optional</span>
                    <select
                      value={contactId}
                      onChange={(event) => setContactId(event.target.value)}
                    >
                      <option value="">No contact association</option>
                      {contacts
                        .filter((contact) => !contact.archivedAt)
                        .map((contact) => (
                          <option key={contact._id} value={contact._id}>
                            {contact.name} — {contact.email}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Verification note
                    <textarea
                      rows="3"
                      minLength="1"
                      maxLength="500"
                      required
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      placeholder="Record how the business match was verified"
                    />
                  </label>
                  <button
                    type="submit"
                    className="button button-primary"
                    disabled={busy || !companyId}
                  >
                    {busy ? 'Saving association…' : 'Associate after verification'}
                  </button>
                </form>
              )}
              {selected.companyId && (
                <p className="enquiry-associated-note">
                  This request is linked to an existing company. Review history is preserved; no CRM
                  lead was created.
                </p>
              )}
              {selected.reviewHistory?.length > 0 && (
                <section className="enquiry-history">
                  <h3>Review history</h3>
                  <ol>
                    {selected.reviewHistory.map((entry, index) => (
                      <li key={`${entry.eventType}-${entry.createdAt}-${index}`}>
                        <strong>
                          {entry.eventType === 'RECEIVED'
                            ? 'Enquiry received'
                            : 'Associated after review'}
                        </strong>
                        <time>{safeDate(entry.createdAt)}</time>
                        {entry.verificationNote && <p>{entry.verificationNote}</p>}
                      </li>
                    ))}
                  </ol>
                </section>
              )}
            </>
          )}
        </section>
      </div>
    </section>
  );
}
