import { useCallback, useEffect, useState } from 'react';
import './marketing.css';

function date(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
}

export default function MarketingPage({ auth }) {
  const [data, setData] = useState(null);
  const [state, setState] = useState('loading');
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const load = useCallback(
    async (nextPage = 1) => {
      setState('loading');
      setError('');
      try {
        const result = await auth.request(`/marketing/overview?page=${nextPage}&limit=20`);
        setData(result.overview || result);
        setPage(nextPage);
        setState('ready');
      } catch {
        setError('Marketing activity could not be loaded. Check your connection and try again.');
        setState('error');
      }
    },
    [auth],
  );
  useEffect(() => {
    void load();
  }, [load]);
  if (state === 'loading')
    return (
      <section className="market-page">
        <div className="market-loading" role="status">
          Loading marketing overview…
        </div>
      </section>
    );
  if (state === 'error')
    return (
      <section className="market-page">
        <h1>Marketing overview</h1>
        <p className="market-error" role="alert">
          {error}
        </p>
        <button className="button button-primary" type="button" onClick={() => void load()}>
          Try again
        </button>
      </section>
    );
  const { engagement, intent, enquiries } = data;
  return (
    <section className="market-page">
      <header className="market-heading">
        <div>
          <p className="market-kicker">Demand &amp; engagement</p>
          <h1>Marketing overview</h1>
          <p>Review consented website activity, explainable buying intent, and demo enquiries.</p>
        </div>
        <button className="button button-secondary" type="button" onClick={() => void load(page)}>
          Refresh
        </button>
      </header>
      <div className="market-summary" aria-label="Overview counts">
        <article>
          <span>Website events</span>
          <strong>{engagement.totalEvents}</strong>
        </article>
        <article>
          <span>Anonymous events</span>
          <strong>{engagement.anonymousEvents}</strong>
        </article>
        <article>
          <span>Associated events</span>
          <strong>{engagement.associatedEvents}</strong>
        </article>
        <article>
          <span>Demo enquiries</span>
          <strong>{enquiries.totalEnquiries}</strong>
        </article>
      </div>
      <div className="market-grid">
        <section className="market-panel">
          <div className="market-panel-heading">
            <div>
              <h2>Buying intent</h2>
              <p>Website signals only. Manual sales activity is excluded.</p>
            </div>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Intent</th>
                  <th>Score</th>
                  <th>Recent evidence</th>
                </tr>
              </thead>
              <tbody>
                {intent.companies.map((item) => (
                  <tr key={item.company.id}>
                    <td>
                      <strong>{item.company.name}</strong>
                      <small>
                        {[item.company.industry, item.company.location?.city]
                          .filter(Boolean)
                          .join(' · ') || 'Company profile'}
                      </small>
                    </td>
                    <td>
                      {item.known ? (
                        <span className={`intent-pill intent-${item.classification.toLowerCase()}`}>
                          {item.classification}
                        </span>
                      ) : (
                        <span className="unknown-pill">Unknown</span>
                      )}
                    </td>
                    <td>{item.known ? item.score : '—'}</td>
                    <td>
                      {item.known
                        ? item.evidence.slice(-3).map((signal) => (
                            <span
                              className="evidence-item"
                              key={`${signal.type}-${signal.occurredAt}`}
                              title={date(signal.occurredAt)}
                            >
                              {signal.type}{' '}
                              <small>
                                +{signal.points} ·{' '}
                                {new Date(signal.occurredAt).toLocaleDateString()}
                              </small>
                            </span>
                          ))
                        : 'No website signals'}
                    </td>
                  </tr>
                ))}
                {intent.companies.length === 0 && (
                  <tr>
                    <td colSpan="4" className="market-empty">
                      No active companies to display.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="intent-legend">
            Low 0–39 <span>·</span> Medium 40–69 <span>·</span> High 70–100 <span>·</span> Maximum
            score 100
          </p>
        </section>
        <section className="market-panel">
          <div className="market-panel-heading">
            <div>
              <h2>Recent website activity</h2>
              <p>Anonymous visitor identities stay private in this view.</p>
            </div>
          </div>
          <ol className="activity-feed">
            {engagement.recent.map((item, index) => (
              <li key={`${item.type}-${item.occurredAt}-${index}`}>
                <span className="feed-mark" />
                <div>
                  <strong>{item.type}</strong>
                  <p>
                    {item.company?.name || 'Anonymous visitor'}
                    {item.contact?.name ? ` · ${item.contact.name}` : ''}
                  </p>
                  <time>{date(item.occurredAt)}</time>
                </div>
              </li>
            ))}
            {engagement.recent.length === 0 && (
              <li className="market-empty">No consented website activity has been recorded.</li>
            )}
          </ol>
        </section>
      </div>
      {Math.max(engagement.pagination.totalPages, intent.pagination.totalPages) > 1 && (
        <nav className="market-pagination" aria-label="Marketing overview pages">
          <button type="button" disabled={page <= 1} onClick={() => void load(page - 1)}>
            Previous
          </button>
          <span>
            Page {page} of{' '}
            {Math.max(engagement.pagination.totalPages, intent.pagination.totalPages)}
          </span>
          <button
            type="button"
            disabled={
              page >= Math.max(engagement.pagination.totalPages, intent.pagination.totalPages)
            }
            onClick={() => void load(page + 1)}
          >
            Next
          </button>
        </nav>
      )}
      <p className="market-footnote">
        Demo requests are reviewed by authorized employees. They do not automatically create or
        merge CRM records.
      </p>
    </section>
  );
}
