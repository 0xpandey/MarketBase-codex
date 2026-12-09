import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import DemoEnquiriesPage from '../demoEnquiries/DemoEnquiriesPage.jsx';

afterEach(cleanup);

it('lets an authorized reviewer verify and associate an enquiry without creating a lead', async () => {
  const enquiry = {
    id: 'enquiry-1',
    name: 'Asha Rao',
    businessEmail: 'asha@jewel.example',
    companyName: 'Rao Jewellers',
    trackingConsent: false,
    revision: 2,
    createdAt: '2026-11-01T00:00:00Z',
    candidates: { companies: [{ id: 'company-1', name: 'Rao Jewellers' }] },
  };
  const request = vi.fn(async (path) => {
    if (path === '/demo-enquiries?page=1&limit=100') return { enquiries: [enquiry] };
    if (path === '/companies?page=1&limit=100')
      return { companies: [{ _id: 'company-1', name: 'Rao Jewellers' }] };
    if (path === '/demo-enquiries/enquiry-1') return { enquiry };
    if (path === '/companies/company-1/contacts?limit=100') return { contacts: [] };
    if (path === '/demo-enquiries/enquiry-1/association')
      return { enquiry: { ...enquiry, companyId: 'company-1' } };
    return {};
  });
  render(<DemoEnquiriesPage auth={{ request }} role="Sales Manager" />);

  fireEvent.click(await screen.findByRole('button', { name: /Asha Rao/ }));
  expect(await screen.findByText('No optional analytics consent')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Verification note'), {
    target: { value: 'Confirmed by the store website and business email.' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Associate after verification' }));

  await screen.findByRole('status');
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith('/demo-enquiries/enquiry-1/association', {
      method: 'POST',
      body: {
        expectedRevision: 2,
        companyId: 'company-1',
        verificationNote: 'Confirmed by the store website and business email.',
      },
    }),
  );
  expect(screen.getByText(/no lead was created/i)).toBeInTheDocument();
  expect(request).not.toHaveBeenCalledWith('/leads', expect.anything());
});

it('does not show association controls to a representative for an unassociated enquiry', async () => {
  const request = vi.fn(async (path) => {
    if (path === '/demo-enquiries?page=1&limit=100') return { enquiries: [] };
    return {};
  });
  render(<DemoEnquiriesPage auth={{ request }} role="Sales Representative" />);
  expect(await screen.findByText('No demo requests yet.')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Verify and associate' })).not.toBeInTheDocument();
  expect(request).not.toHaveBeenCalledWith('/companies?page=1&limit=100');
});
