import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthApiError } from '../auth/authApi.js';
import CompaniesPage from './CompaniesPage.jsx';

const firstCompany = {
  _id: 'company-1',
  name: 'Northstar Systems',
  website: 'https://northstar.example',
  industry: 'Technology',
  status: 'Customer',
  size: 'Medium',
  location: { country: 'Canada' },
  assignedRepId: 'rep-1',
  revision: 3,
};

afterEach(cleanup);

function setup(role = 'Sales Manager', intent = null) {
  const request = vi.fn(async (path) => {
    if (path.startsWith('/companies?'))
      return { companies: [firstCompany], meta: { pagination: { total: 1, pages: 1 } } };
    if (path === '/companies/sales-representatives')
      return {
        representatives: [
          { id: 'rep-1', email: 'rep@example.test' },
          { id: 'rep-2', email: 'second@example.test' },
        ],
      };
    if (path === '/companies/company-1') return { company: firstCompany };
    if (path === '/companies/company-1/buying-intent') return { intent };
    if (path === '/companies/company-1/ownership-history')
      return {
        history: [
          {
            _id: 'event-1',
            eventType: 'INITIAL_ASSIGNMENT',
            createdAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      };
    if (path === '/companies/company-1/lifecycle-history')
      return {
        history: [
          {
            _id: 'lifecycle-1',
            eventType: 'ARCHIVED',
            performedBy: { role: 'Sales Manager' },
            createdAt: '2026-02-01T00:00:00.000Z',
          },
        ],
      };
    if (path === '/companies/company-1/assignment')
      return { company: { ...firstCompany, assignedRepId: 'rep-2', revision: 4 } };
    return {};
  });
  const user = { id: 'user-1', email: 'user@example.test', role };
  render(<CompaniesPage auth={{ request }} user={user} />);
  return request;
}

describe('Companies page', () => {
  it('loads and displays workspace companies and server pagination', async () => {
    const request = setup();
    expect(await screen.findByRole('button', { name: 'Northstar Systems' })).toBeInTheDocument();
    expect(screen.getByText('1 companies')).toBeInTheDocument();
    expect(request).toHaveBeenCalledWith(expect.stringContaining('archiveStatus=active'));
  });

  it('shows profile and ownership history from the API when a record is opened', async () => {
    const request = setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Northstar Systems' }));
    expect(await screen.findByRole('heading', { name: /Northstar Systems/ })).toBeInTheDocument();
    expect(await screen.findByText('INITIAL_ASSIGNMENT')).toBeInTheDocument();
    expect(await screen.findByText('ARCHIVED')).toBeInTheDocument();
    expect(request).toHaveBeenCalledWith('/companies/company-1/ownership-history');
    expect(request).toHaveBeenCalledWith('/companies/company-1/lifecycle-history');
  });

  it('explains company buying intent with score, signal weight, and manual activity exclusion', async () => {
    const request = setup('Sales Manager', {
      known: true,
      score: 40,
      classification: 'Medium',
      evidence: [{ type: 'Product page', points: 10, occurredAt: '2026-11-01T00:00:00Z' }],
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Northstar Systems' }));
    expect(await screen.findByText('Medium · 40/100')).toBeInTheDocument();
    expect(screen.getByText('Product page')).toBeInTheDocument();
    expect(screen.getByText('+10')).toBeInTheDocument();
    expect(screen.getByText(/Manual sales activity is excluded/i)).toBeInTheDocument();
    expect(request).toHaveBeenCalledWith('/companies/company-1/buying-intent');
  });

  it('keeps lifecycle actions out of the representative view', async () => {
    setup('Sales Representative');
    fireEvent.click(await screen.findByRole('button', { name: 'Northstar Systems' }));
    await screen.findByRole('heading', { name: /Northstar Systems/ });
    expect(screen.queryByRole('button', { name: 'Archive', exact: true })).not.toBeInTheDocument();
  });

  it('shows an empty state when the server returns no matching companies', async () => {
    const request = vi.fn(async (path) => {
      if (path.startsWith('/companies?'))
        return { companies: [], meta: { pagination: { total: 0, totalPages: 0 } } };
      return { representatives: [] };
    });
    render(<CompaniesPage auth={{ request }} user={{ id: 'user-1', role: 'Admin' }} />);
    expect(await screen.findByText(/no companies found/i)).toBeInTheDocument();
  });

  it('shows a safe error state when company loading fails', async () => {
    const request = vi.fn(async () => {
      throw new AuthApiError(503, 'SERVICE_UNAVAILABLE');
    });
    render(<CompaniesPage auth={{ request }} user={{ id: 'user-1', role: 'Marketing Manager' }} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/request could not be completed/i);
  });

  it('shows duplicate candidates for review without providing an override', async () => {
    const request = setup('Sales Representative');
    request.mockImplementation(async (path, _options) => {
      if (path.startsWith('/companies?'))
        return { companies: [], meta: { pagination: { total: 0, totalPages: 0 } } };
      if (path === '/companies')
        throw new AuthApiError(409, 'DUPLICATE_COMPANY_CANDIDATES', {
          candidates: [{ _id: 'existing-1', name: 'Existing Company', status: 'Customer' }],
        });
      return {};
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Add company' }));
    fireEvent.change(screen.getByLabelText('Company name'), {
      target: { value: 'Existing Company' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save company' }));
    expect(await screen.findByText(/possible matches/i)).toBeInTheDocument();
    expect(await screen.findByText('Existing Company')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /create anyway|ignore duplicate/i }),
    ).not.toBeInTheDocument();
  });

  it('reassigns through one revisioned operation with the supplied reason', async () => {
    const request = setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Northstar Systems' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reassign' }));
    fireEvent.change(screen.getByLabelText('Sales representative'), { target: { value: 'rep-2' } });
    fireEvent.change(screen.getByLabelText('Reason for reassignment'), {
      target: { value: 'Territory change' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reassign company' }));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith('/companies/company-1/assignment', {
        method: 'PATCH',
        body: { assignedRepId: 'rep-2', reason: 'Territory change', expectedRevision: 3 },
      }),
    );
  });
});
