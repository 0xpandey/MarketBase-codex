import { useCallback, useEffect, useState } from 'react';

const priorities = ['Low', 'Medium', 'High'];
const activeStatuses = ['To Do', 'In Progress'];

export default function TasksPage({ auth, user }) {
  const [tasks, setTasks] = useState([]);
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, totalPages: 1 });
  const [title, setTitle] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [taskPriority, setTaskPriority] = useState('Medium');
  const [assignees, setAssignees] = useState([]);
  const [assignedToId, setAssignedToId] = useState(user.id);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '20',
        sortBy: 'dueAt',
        sortOrder: 'asc',
      });
      if (status) params.set('status', status);
      if (priority) params.set('priority', priority);
      const result = await auth.request(`/tasks?${params}`);
      setTasks(result.tasks ?? []);
      setPagination(result.meta?.pagination ?? result.pagination ?? { total: 0, totalPages: 1 });
      setError('');
    } catch {
      setError('Tasks could not be loaded. Retry to check your assignments.');
    }
  }, [auth, page, status, priority]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!['Admin', 'Sales Manager'].includes(user.role)) return;
    const path = user.role === 'Admin' ? '/users' : '/companies/sales-representatives';
    void auth
      .request(path)
      .then((result) => {
        const people = (user.role === 'Admin' ? result.employees : result.representatives) ?? [];
        const eligible = people.filter(
          (person) =>
            person.status === 'active' &&
            (user.role === 'Admin' || person.role === 'Sales Representative'),
        );
        setAssignees(eligible);
        if (user.role === 'Sales Manager' && eligible[0]) setAssignedToId(eligible[0].id);
      })
      .catch(() => setError('Assignees could not be loaded. You can retry the page.'));
  }, [auth, user.id, user.role]);
  async function create(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await auth.request('/tasks', {
        method: 'POST',
        body: {
          title: title.trim(),
          dueAt: new Date(dueAt).toISOString(),
          priority: taskPriority,
          assignedToId,
        },
      });
      setTitle('');
      setDueAt('');
      setTaskPriority('Medium');
      setPage(1);
      await load();
    } catch {
      setError('Task could not be created. Check the due date and try again.');
    } finally {
      setBusy(false);
    }
  }
  async function transition(task, action) {
    setBusy(true);
    setError('');
    try {
      const path =
        action === 'completion'
          ? `/tasks/${task.id ?? task._id}/${action}`
          : `/tasks/${task.id ?? task._id}/status`;
      await auth.request(path, {
        method: 'POST',
        body:
          action === 'completion'
            ? { expectedRevision: task.revision }
            : { expectedRevision: task.revision, status: action },
      });
      await load();
    } catch {
      setError('Task changed or could not be updated. Refresh the list and try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="tasks-page">
      <header className="page-heading">
        <div>
          <h1>Tasks</h1>
          <p>Follow-ups assigned to you, with persistent due-date reminders.</p>
        </div>
      </header>
      <form className="task-create" onSubmit={create}>
        <label>
          Task title
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength="200"
            required
          />
        </label>
        <label>
          Due date
          <input
            type="datetime-local"
            value={dueAt}
            onChange={(event) => setDueAt(event.target.value)}
            required
          />
        </label>
        <label>
          Priority
          <select value={taskPriority} onChange={(event) => setTaskPriority(event.target.value)}>
            {priorities.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        {['Admin', 'Sales Manager'].includes(user.role) && (
          <label>
            Assign to
            <select
              value={assignedToId}
              onChange={(event) => setAssignedToId(event.target.value)}
              required
            >
              <option value="" disabled>
                Select employee
              </option>
              {assignees.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.email} · {person.role}
                </option>
              ))}
            </select>
          </label>
        )}
        <button className="button button-primary" disabled={busy || !dueAt || !assignedToId}>
          Add task
        </button>
      </form>
      <div className="task-filters">
        <label>
          Status
          <select
            value={status}
            onChange={(event) => {
              setPage(1);
              setStatus(event.target.value);
            }}
          >
            <option value="">All statuses</option>
            {['To Do', 'In Progress', 'Completed', 'Cancelled'].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        <label>
          Priority
          <select
            value={priority}
            onChange={(event) => {
              setPage(1);
              setPriority(event.target.value);
            }}
          >
            <option value="">All priorities</option>
            {priorities.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        <span>{pagination.total} tasks</span>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}{' '}
          <button className="text-button" onClick={() => void load()}>
            Retry
          </button>
        </p>
      )}
      {tasks.length ? (
        <div className="task-table-wrap">
          <table className="task-table">
            <thead>
              <tr>
                <th>Task</th>
                <th>Due</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Assigned to</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((task) => (
                <tr key={task.id ?? task._id}>
                  <td>
                    <strong>{task.title}</strong>
                    {task.description && <small>{task.description}</small>}
                  </td>
                  <td>{task.dueAt ? new Date(task.dueAt).toLocaleString() : '—'}</td>
                  <td>
                    <span className={`priority-${task.priority?.toLowerCase()}`}>
                      {task.priority}
                    </span>
                  </td>
                  <td>{task.status}</td>
                  <td>{task.assignee?.email ?? user.email}</td>
                  <td>
                    {activeStatuses.includes(task.status) && (
                      <>
                        <button
                          className="text-button"
                          disabled={busy}
                          onClick={() => void transition(task, 'In Progress')}
                        >
                          Start
                        </button>
                        <button
                          className="text-button"
                          disabled={busy}
                          onClick={() => void transition(task, 'completion')}
                        >
                          Complete
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        !error && (
          <p className="dashboard-empty">No tasks match these filters. Create a follow-up above.</p>
        )
      )}
      <footer className="task-pagination">
        <button
          className="button button-secondary"
          disabled={page <= 1}
          onClick={() => setPage((value) => value - 1)}
        >
          Previous
        </button>
        <span>
          Page {page} of {Math.max(1, pagination.totalPages)}
        </span>
        <button
          className="button button-secondary"
          disabled={page >= pagination.totalPages}
          onClick={() => setPage((value) => value + 1)}
        >
          Next
        </button>
      </footer>
    </section>
  );
}
