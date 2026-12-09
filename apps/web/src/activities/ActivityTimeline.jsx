import { useEffect, useState } from 'react';

const messageFor = (error) =>
  error?.response?.data?.error?.message ?? error?.message ?? 'Unable to load activity history.';

export default function ActivityTimeline({ auth, path, title = 'Activity timeline' }) {
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, totalPages: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true);
    auth
      .request(`${path}?page=${page}&limit=20`)
      .then((data) => {
        if (!active) return;
        const next = data?.activities ?? [];
        setItems((current) => (page === 1 ? next : [...current, ...next]));
        setPagination(data?.meta?.pagination ?? { total: next.length, totalPages: 1 });
        setError('');
      })
      .catch((cause) => {
        if (active) setError(messageFor(cause));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [auth, path, page]);
  return (
    <section className="activity-timeline">
      <h3>
        {title} <span>({pagination.total})</span>
      </h3>
      {error && (
        <p className="company-error" role="alert">
          {error}
        </p>
      )}
      {!loading && !items.length && !error && (
        <p className="company-state">No activities recorded.</p>
      )}
      <ol>
        {items.map((item) => (
          <li key={item._id}>
            <div className="activity-timeline-heading">
              <strong>
                {item.type}: {item.title}
              </strong>
              <span className={`activity-status status-${item.status.toLowerCase()}`}>
                {item.status}
              </span>
            </div>
            {item.description && <p>{item.description}</p>}
            <small>
              {new Date(item.occurredAt).toLocaleString()}
              {item.dueAt ? ` · Due ${new Date(item.dueAt).toLocaleString()}` : ''}
              {item.status === 'Pending' && item.dueAt && new Date(item.dueAt) < new Date()
                ? ' · Overdue'
                : ''}
            </small>
          </li>
        ))}
      </ol>
      {loading && (
        <p className="company-state" role="status">
          Loading activity timeline…
        </p>
      )}
      {page < pagination.totalPages && (
        <button type="button" className="text-button" onClick={() => setPage((value) => value + 1)}>
          Load more activities
        </button>
      )}
    </section>
  );
}
