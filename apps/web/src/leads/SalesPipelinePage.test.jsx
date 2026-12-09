import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import SalesPipelinePage from './SalesPipelinePage.jsx';

describe('SalesPipelinePage', () => {
  it('groups authorized lead results into stages and uses revisioned stage transitions', async () => {
    const lead = {
      _id: 'lead-1',
      companyId: 'company-1',
      source: 'Referral',
      stage: 'New',
      revision: 3,
    };
    const request = vi.fn(async (path, options = {}) => {
      if (path.startsWith('/leads?')) {
        const stage = new URLSearchParams(path.split('?')[1]).get('stage');
        return {
          leads: stage === 'New' ? [lead] : [],
          meta: { pagination: { total: stage === 'New' ? 1 : 0, totalPages: 1 } },
        };
      }
      if (path === '/companies?page=1&limit=100')
        return { companies: [{ _id: 'company-1', name: 'North Star' }] };
      if (path === '/companies/sales-representatives') return { representatives: [] };
      if (path === '/leads/lead-1/stage-transitions' && options.method === 'POST')
        return { lead: { ...lead, stage: 'Qualified', revision: 4 } };
      throw new Error(`Unexpected request: ${path}`);
    });
    render(
      <SalesPipelinePage
        auth={{ request }}
        user={{ id: 'rep-1', role: 'Sales Representative' }}
        onOpenLead={vi.fn()}
      />,
    );
    expect(await screen.findByRole('button', { name: 'North Star' })).toBeTruthy();
    expect(screen.getByLabelText('1 leads')).toBeTruthy();
    fireEvent.change(screen.getAllByLabelText('Move to')[0], { target: { value: 'Qualified' } });
    fireEvent.change(screen.getAllByLabelText('Reason')[0], {
      target: { value: 'Needs confirmed' },
    });
    fireEvent.click(screen.getAllByRole('button', { name: 'Update stage' })[0]);
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith('/leads/lead-1/stage-transitions', {
        method: 'POST',
        body: { stage: 'Qualified', reason: 'Needs confirmed', expectedRevision: 3 },
      }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent('Lead stage updated.');
  });
});
