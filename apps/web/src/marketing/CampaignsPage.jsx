import { useCallback, useEffect, useState } from 'react';
import './marketing.css';

const statuses = ['Not Started', 'Engaged', 'Responded', 'Converted', 'Disqualified'];
function message(error) {
  return error?.status === 409
    ? 'This campaign changed in another session. Refresh it before trying again.'
    : 'The campaign request could not be completed. Check your access and try again.';
}

export default function CampaignsPage({ auth, role }) {
  const [items, setItems] = useState([]);
  const [selected, setSelected] = useState(null);
  const [targets, setTargets] = useState([]);
  const [checked, setChecked] = useState([]);
  const [form, setForm] = useState({
    name: '',
    description: '',
    industry: '',
    minimumIntent: '',
    companySize: '',
    country: '',
    state: '',
    city: '',
  });
  const [state, setState] = useState('loading');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(async () => {
    setState('loading');
    setError('');
    try {
      const result = await auth.request('/campaigns?page=1&limit=100');
      setItems(result.campaigns || []);
      setState('ready');
    } catch (requestError) {
      setError(message(requestError));
      setState('error');
    }
  }, [auth]);
  useEffect(() => {
    void load();
  }, [load]);
  async function open(campaign) {
    setSelected(campaign);
    setNotice('');
    setError('');
    setTargets([]);
    try {
      const [detail, preview] = await Promise.all([
        auth.request(`/campaigns/${campaign._id}?page=1&limit=100`),
        auth.request(`/campaigns/${campaign._id}/targets?page=1&limit=100`),
      ]);
      setSelected(detail.campaign);
      setTargets(preview.companies || []);
    } catch (requestError) {
      setError(message(requestError));
    }
  }
  async function create(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await auth.request('/campaigns', {
        method: 'POST',
        body: {
          name: form.name.trim(),
          description: form.description.trim(),
          targetCriteria: {
            ...(form.industry ? { industry: form.industry.trim() } : {}),
            ...(form.minimumIntent ? { minimumIntent: form.minimumIntent } : {}),
            ...(form.companySize ? { companySize: form.companySize } : {}),
            ...(['country', 'state', 'city'].some((key) => form[key].trim())
              ? {
                  location: Object.fromEntries(
                    ['country', 'state', 'city']
                      .filter((key) => form[key].trim())
                      .map((key) => [key, form[key].trim()]),
                  ),
                }
              : {}),
          },
        },
      });
      setForm({
        name: '',
        description: '',
        industry: '',
        minimumIntent: '',
        companySize: '',
        country: '',
        state: '',
        city: '',
      });
      setNotice('Draft campaign created. Review targets before activation.');
      await load();
      if (result.campaign) await open(result.campaign);
    } catch (requestError) {
      setError(message(requestError));
    } finally {
      setBusy(false);
    }
  }
  async function run(path, body) {
    if (!selected) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await auth.request(path, { method: 'POST', body });
      setNotice('Campaign updated.');
      await load();
      const latest = items.find((item) => item._id === selected._id);
      await open(latest || selected);
    } catch (requestError) {
      setError(message(requestError));
    } finally {
      setBusy(false);
    }
  }
  async function addMembers() {
    if (!selected || !checked.length) return;
    setBusy(true);
    setError('');
    try {
      await auth.request(`/campaigns/${selected._id}/members`, {
        method: 'POST',
        body: { companyIds: checked },
      });
      setChecked([]);
      setNotice('Selected companies added to the campaign.');
      await open(selected);
    } catch (requestError) {
      setError(message(requestError));
    } finally {
      setBusy(false);
    }
  }
  async function changeMember(member, status) {
    setBusy(true);
    setError('');
    try {
      await auth.request(`/campaigns/${selected._id}/members/${member.company.id}`, {
        method: 'PATCH',
        body: { expectedRevision: member.revision, status },
      });
      setNotice('Member status updated.');
      await open(selected);
    } catch (requestError) {
      setError(message(requestError));
    } finally {
      setBusy(false);
    }
  }
  async function removeMember(member) {
    setBusy(true);
    setError('');
    try {
      await auth.request(`/campaigns/${selected._id}/members/${member.company.id}`, {
        method: 'DELETE',
        body: { expectedRevision: member.revision },
      });
      setNotice('Company removed from active targeting; its campaign history is retained.');
      await open(selected);
    } catch (requestError) {
      setError(message(requestError));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="market-page">
      <header className="market-heading">
        <div>
          <p className="market-kicker">Audience planning</p>
          <h1>Campaigns</h1>
          <p>Build a target list, review company fit, and track engagement with your team.</p>
        </div>
        <button className="button button-secondary" type="button" onClick={() => void load()}>
          Refresh
        </button>
      </header>
      {error && (
        <p className="market-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="market-success" role="status">
          {notice}
        </p>
      )}
      <div className="campaign-layout">
        <section className="market-panel campaign-list">
          <div className="market-panel-heading">
            <div>
              <h2>Campaign workspace</h2>
              <p>{items.length} campaigns</p>
            </div>
          </div>
          {state === 'loading' ? (
            <p className="market-loading">Loading campaigns…</p>
          ) : state === 'error' ? (
            <p className="market-empty">Campaigns are unavailable.</p>
          ) : items.length ? (
            <ul>
              {items.map((campaign) => (
                <li key={campaign._id}>
                  <button
                    type="button"
                    className={`campaign-choice${selected?._id === campaign._id ? ' is-selected' : ''}`}
                    onClick={() => void open(campaign)}
                  >
                    <strong>{campaign.name}</strong>
                    <span>
                      {campaign.status} · updated{' '}
                      {new Date(campaign.updatedAt).toLocaleDateString()}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="market-empty">No campaigns yet. Create a draft to begin planning.</p>
          )}
          <form className="campaign-create" onSubmit={create}>
            <h3>Create a draft</h3>
            <label>
              Campaign name
              <input
                value={form.name}
                maxLength="200"
                required
                onChange={(event) => setForm({ ...form, name: event.target.value })}
              />
            </label>
            <label>
              Purpose <span className="optional">Optional</span>
              <textarea
                value={form.description}
                maxLength="2000"
                rows="2"
                onChange={(event) => setForm({ ...form, description: event.target.value })}
              />
            </label>
            <label>
              Industry <span className="optional">Optional</span>
              <input
                value={form.industry}
                maxLength="100"
                onChange={(event) => setForm({ ...form, industry: event.target.value })}
              />
            </label>
            <label>
              Minimum buying intent <span className="optional">Optional</span>
              <select
                value={form.minimumIntent}
                onChange={(event) => setForm({ ...form, minimumIntent: event.target.value })}
              >
                <option value="">Any known or unknown</option>
                <option>Low</option>
                <option>Medium</option>
                <option>High</option>
              </select>
            </label>
            <label>
              Company size <span className="optional">Optional</span>
              <select
                value={form.companySize}
                onChange={(event) => setForm({ ...form, companySize: event.target.value })}
              >
                <option value="">Any size</option>
                <option>Small</option>
                <option>Medium</option>
                <option>Large</option>
              </select>
            </label>
            <div className="criteria-location">
              <label>
                Country
                <input
                  maxLength="100"
                  value={form.country}
                  onChange={(event) => setForm({ ...form, country: event.target.value })}
                />
              </label>
              <label>
                State
                <input
                  maxLength="100"
                  value={form.state}
                  onChange={(event) => setForm({ ...form, state: event.target.value })}
                />
              </label>
              <label>
                City
                <input
                  maxLength="100"
                  value={form.city}
                  onChange={(event) => setForm({ ...form, city: event.target.value })}
                />
              </label>
            </div>
            <button type="submit" className="button button-primary" disabled={busy}>
              Create draft
            </button>
          </form>
        </section>
        <section className="market-panel campaign-detail">
          {!selected ? (
            <div className="campaign-empty">
              <h2>Select a campaign</h2>
              <p>Review matching companies and campaign members here.</p>
            </div>
          ) : (
            <>
              <div className="market-panel-heading">
                <div>
                  <p className="market-kicker">{selected.status}</p>
                  <h2>{selected.name}</h2>
                  <p>{selected.description || 'No description provided.'}</p>
                </div>
              </div>
              <div className="campaign-actions">
                {selected.status === 'Draft' && (
                  <button
                    className="button button-primary"
                    disabled={busy}
                    onClick={() =>
                      void run(`/campaigns/${selected._id}/activation`, {
                        expectedRevision: selected.revision,
                      })
                    }
                  >
                    Activate campaign
                  </button>
                )}
                {selected.status === 'Active' && (
                  <button
                    className="button button-secondary"
                    disabled={busy}
                    onClick={() =>
                      void run(`/campaigns/${selected._id}/completion`, {
                        expectedRevision: selected.revision,
                      })
                    }
                  >
                    Complete campaign
                  </button>
                )}
                {selected.status === 'Completed' && role === 'Admin' && (
                  <button
                    className="button button-secondary"
                    disabled={busy}
                    onClick={() => {
                      const reason = window.prompt('Reason for reopening this campaign:');
                      if (reason?.trim())
                        void run(`/campaigns/${selected._id}/reopenings`, {
                          expectedRevision: selected.revision,
                          reason,
                        });
                    }}
                  >
                    Reopen campaign
                  </button>
                )}
              </div>
              <div className="criteria-row">
                <strong>Target criteria</strong>
                <span>
                  {[
                    selected.targetCriteria?.industry,
                    selected.targetCriteria?.minimumIntent &&
                      `${selected.targetCriteria.minimumIntent}+ intent`,
                    selected.targetCriteria?.companySize,
                    selected.targetCriteria?.location?.city,
                    selected.targetCriteria?.location?.state,
                    selected.targetCriteria?.location?.country,
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'No criteria set'}
                </span>
              </div>
              {['Draft', 'Active'].includes(selected.status) && (
                <div className="target-box">
                  <h3>Matching companies</h3>
                  <p>
                    Review the criteria match and select companies manually. Unknown intent is shown
                    separately.
                  </p>
                  {targets.length ? (
                    <div className="target-list">
                      {targets.map((company) => (
                        <label key={company.id}>
                          <input
                            type="checkbox"
                            checked={checked.includes(company.id)}
                            onChange={(event) =>
                              setChecked(
                                event.target.checked
                                  ? [...checked, company.id]
                                  : checked.filter((id) => id !== company.id),
                              )
                            }
                          />
                          <span>
                            <strong>{company.name}</strong>
                            <small>
                              {company.industry || 'Industry not set'} ·{' '}
                              {company.intent.known
                                ? `${company.intent.classification} (${company.intent.score})`
                                : 'Intent unknown'}
                              {company.intent.known
                                ? ` · ${company.intent.evidence.map((item) => item.type).join(', ')}`
                                : ''}
                            </small>
                          </span>
                        </label>
                      ))}
                    </div>
                  ) : (
                    <p className="market-empty">No matching companies found on this page.</p>
                  )}
                  {checked.length > 0 && (
                    <button
                      className="button button-primary"
                      disabled={busy}
                      onClick={() => void addMembers()}
                    >
                      Add {checked.length} selected
                    </button>
                  )}
                </div>
              )}
              <div className="member-heading">
                <h3>Campaign members</h3>
                <span>{selected.accounts?.length || 0}</span>
              </div>
              {selected.accounts?.length ? (
                <div className="member-list">
                  {selected.accounts.map((member) => (
                    <article key={member.id}>
                      <div>
                        <strong>{member.company.name}</strong>
                        <small>
                          {member.company.industry || 'Company'}
                          {member.reviewRequired
                            ? ' · Review: no longer matches current criteria'
                            : ''}
                        </small>
                      </div>
                      {selected.status === 'Active' ? (
                        <>
                          <select
                            aria-label={`Engagement status for ${member.company.name}`}
                            value={member.status}
                            disabled={busy || Boolean(member.removedAt)}
                            onChange={(event) => void changeMember(member, event.target.value)}
                          >
                            {statuses.map((status) => (
                              <option key={status}>{status}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="remove-member"
                            disabled={busy || Boolean(member.removedAt)}
                            onClick={() => void removeMember(member)}
                          >
                            Remove
                          </button>
                        </>
                      ) : (
                        <span className="member-status">
                          {member.removedAt ? 'Removed · history retained' : member.status}
                        </span>
                      )}
                    </article>
                  ))}
                </div>
              ) : (
                <p className="market-empty">No companies have been selected yet.</p>
              )}
            </>
          )}
        </section>
      </div>
    </section>
  );
}
