import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import MarketingPage from '../marketing/MarketingPage.jsx';
import CampaignsPage from '../marketing/CampaignsPage.jsx';

afterEach(cleanup);

it('shows buying-intent evidence, thresholds, unknown state, and Manual exclusion explanation', async () => {
  const request = vi.fn(async () => ({
    overview: {
      engagement: {
        totalEvents: 3,
        anonymousEvents: 1,
        associatedEvents: 2,
        recent: [],
        pagination: { totalPages: 1 },
      },
      intent: {
        companies: [
          {
            company: { id: 'c1', name: 'Rao Jewellers', industry: 'Retail' },
            known: true,
            classification: 'Medium',
            score: 55,
            evidence: [{ type: 'Product page', points: 10, occurredAt: '2026-11-01T00:00:00Z' }],
          },
          { company: { id: 'c2', name: 'New Store' }, known: false, evidence: [] },
        ],
        pagination: { totalPages: 1 },
      },
      enquiries: { totalEnquiries: 1 },
    },
  }));
  render(<MarketingPage auth={{ request }} />);
  expect(await screen.findByText('Rao Jewellers')).toBeInTheDocument();
  expect(screen.getByText('Medium')).toBeInTheDocument();
  expect(screen.getByText('Product page')).toBeInTheDocument();
  expect(screen.getByText('Unknown')).toBeInTheDocument();
  expect(screen.getByText(/Manual sales activity is excluded/i)).toBeInTheDocument();
  expect(screen.getByText(/Low 0–39/)).toBeInTheDocument();
});

it('creates a draft campaign and manually adds selected companies', async () => {
  const campaign = {
    _id: 'campaign-1',
    name: 'Retail follow-up',
    status: 'Draft',
    revision: 1,
    accounts: [],
    targetCriteria: {},
  };
  const request = vi.fn(async (path, options) => {
    if (path === '/campaigns?page=1&limit=100') return { campaigns: [campaign] };
    if (path === '/campaigns' && options?.method === 'POST') return { campaign };
    if (path === '/campaigns/campaign-1?page=1&limit=100') return { campaign };
    if (path === '/campaigns/campaign-1/targets?page=1&limit=100')
      return {
        companies: [
          {
            id: 'company-1',
            name: 'Rao Jewellers',
            intent: { known: false, evidence: [] },
          },
        ],
      };
    if (path === '/campaigns/campaign-1/members' && options?.method === 'POST') return {};
    return {};
  });
  render(<CampaignsPage auth={{ request }} role="Marketing Manager" />);

  fireEvent.change(screen.getByLabelText('Campaign name'), {
    target: { value: 'Retail follow-up' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));
  expect(await screen.findByRole('heading', { name: 'Retail follow-up' })).toBeInTheDocument();
  const companyCheckbox = await screen.findByRole('checkbox', { name: /Rao Jewellers/ });
  fireEvent.click(companyCheckbox);
  fireEvent.click(screen.getByRole('button', { name: 'Add 1 selected' }));

  await waitFor(() =>
    expect(request).toHaveBeenCalledWith('/campaigns/campaign-1/members', {
      method: 'POST',
      body: { companyIds: ['company-1'] },
    }),
  );
});
