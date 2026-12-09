import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ActivitiesPage from './ActivitiesPage.jsx';

afterEach(cleanup);

describe('ActivitiesPage', () => {
  it('creates a follow-up task with a Company and optional Contact and Lead associations', async () => {
    const calls = [];
    const request = vi.fn(async (path, options = {}) => {
      calls.push({ path, options });
      if (path.startsWith('/activities?'))
        return { activities: [], meta: { pagination: { total: 0, totalPages: 0 } } };
      if (path === '/companies?page=1&limit=100')
        return { companies: [{ _id: 'company-1', name: 'North Star' }] };
      if (path === '/companies/sales-representatives')
        return { representatives: [{ id: 'rep-2', email: 'rep@example.test' }] };
      if (path.startsWith('/companies/company-1/contacts'))
        return { contacts: [{ _id: 'contact-1', name: 'Riya Mehta' }] };
      if (path.startsWith('/leads?companyId='))
        return { leads: [{ _id: 'lead-1', source: 'Referral', stage: 'Qualified' }] };
      if (path === '/activities' && options.method === 'POST')
        return { activity: { _id: 'activity-1' } };
      throw new Error(`Unexpected request: ${path}`);
    });
    render(
      <ActivitiesPage auth={{ request }} user={{ id: 'rep-1', role: 'Sales Representative' }} />,
    );
    await screen.findByText('No activities in this view.');
    fireEvent.click(screen.getByRole('button', { name: 'Record activity' }));
    await screen.findByRole('option', { name: 'Riya Mehta' });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Call buyer' } });
    fireEvent.change(screen.getByLabelText('Due date and time'), {
      target: { value: '2026-12-10T12:30' },
    });
    fireEvent.change(screen.getByLabelText('Contact (optional)'), {
      target: { value: 'contact-1' },
    });
    fireEvent.change(screen.getByLabelText('Lead (optional)'), { target: { value: 'lead-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save activity' }));
    await waitFor(() =>
      expect(
        calls.find((call) => call.path === '/activities' && call.options.method === 'POST')?.options
          .body,
      ).toMatchObject({
        companyId: 'company-1',
        contactId: 'contact-1',
        leadId: 'lead-1',
        type: 'Task',
        title: 'Call buyer',
      }),
    );
  });

  it('completes pending follow-ups using their current revision', async () => {
    const request = vi.fn(async (path, options = {}) => {
      if (path.startsWith('/activities?'))
        return {
          activities: [
            {
              _id: 'task-1',
              type: 'Task',
              title: 'Prepare proposal',
              status: 'Pending',
              revision: 4,
              dueAt: '2026-12-10T10:00:00Z',
            },
          ],
          meta: { pagination: { total: 1, totalPages: 1 } },
        };
      if (path === '/companies?page=1&limit=100') return { companies: [] };
      if (path === '/activities/task-1/completion' && options.method === 'POST')
        return { activity: { _id: 'task-1', status: 'Completed', revision: 5 } };
      throw new Error(`Unexpected request: ${path}`);
    });
    render(
      <ActivitiesPage auth={{ request }} user={{ id: 'rep-1', role: 'Sales Representative' }} />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Complete' }));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith('/activities/task-1/completion', {
        method: 'POST',
        body: { expectedRevision: 4 },
      }),
    );
    expect(await screen.findByText('Follow-up completed.')).toBeTruthy();
  });
});
