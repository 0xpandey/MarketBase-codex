import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import RecordsPage from './RecordsPage.jsx';

describe('Contacts page', () => {
  it('creates a contact under the selected company and refreshes the list', async () => {
    const companyId = '507f1f77bcf86cd799439011';
    let storedContact;
    const request = vi.fn(async (path, options = {}) => {
      if (path === '/companies?page=1&limit=100')
        return { companies: [{ _id: companyId, name: 'North Star' }] };
      if (path === `/companies/${companyId}/contacts` && options.method === 'POST')
        return {
          contact: (storedContact = { _id: 'contact-1', companyId, ...options.body, revision: 1 }),
        };
      if (path.startsWith(`/companies/${companyId}/contacts`))
        return {
          contacts: storedContact ? [storedContact] : [],
          meta: { pagination: { total: storedContact ? 1 : 0, totalPages: 1 } },
        };
      if (path === '/companies/sales-representatives') return { representatives: [] };
      throw new Error(`Unexpected request: ${path}`);
    });
    render(
      <RecordsPage kind="contacts" auth={{ request }} user={{ role: 'Admin', id: 'admin-1' }} />,
    );
    await screen.findByText('No contacts found.');
    fireEvent.click(screen.getByRole('button', { name: 'Add contact' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Riya Mehta' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'riya@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        `/companies/${companyId}/contacts`,
        expect.objectContaining({ method: 'POST' }),
      ),
    );
    expect(await screen.findByRole('button', { name: 'Riya Mehta' })).toBeTruthy();
  });

  it('creates a Lead linked to a same-company primary Contact', async () => {
    const companyId = '507f1f77bcf86cd799439011';
    const contactId = '507f1f77bcf86cd799439012';
    const request = vi.fn(async (path, options = {}) => {
      if (path === '/companies?page=1&limit=100')
        return { companies: [{ _id: companyId, name: 'North Star' }] };
      if (path.startsWith(`/companies/${companyId}/contacts`))
        return {
          contacts: [{ _id: contactId, name: 'Riya Mehta', email: 'riya@example.com', companyId }],
        };
      if (path.startsWith('/leads?'))
        return { leads: [], meta: { pagination: { total: 0, totalPages: 1 } } };
      if (path === '/companies/sales-representatives') return { representatives: [] };
      if (path === '/leads' && options.method === 'POST')
        return { lead: { _id: 'lead-1', ...options.body } };
      throw new Error(`Unexpected request: ${path}`);
    });
    render(<RecordsPage kind="leads" auth={{ request }} user={{ role: 'Admin', id: 'admin-1' }} />);
    await screen.findByText('No leads found.');
    fireEvent.click(screen.getByRole('button', { name: 'Add lead' }));
    await screen.findByRole('option', { name: /Riya Mehta/ });
    fireEvent.change(screen.getByLabelText('Lead source'), { target: { value: 'Referral' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        '/leads',
        expect.objectContaining({
          method: 'POST',
          body: expect.objectContaining({ companyId, primaryContactId: contactId }),
        }),
      ),
    );
  });
});
