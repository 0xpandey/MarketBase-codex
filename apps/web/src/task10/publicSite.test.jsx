import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PublicSite from '../../../erp-demo/src/App.jsx';

const accepted = { ok: true, json: async () => ({ data: { accepted: true } }) };

beforeEach(() => {
  localStorage.clear();
  let id = 0;
  vi.stubGlobal('crypto', {
    randomUUID: () => `id-${++id}`,
    getRandomValues: (bytes) => bytes.fill(42),
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => accepted),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('public jewellery ERP site', () => {
  it('collects no events before opt-in, honors rejection, and clears identifiers on withdrawal', async () => {
    const fetch = globalThis.fetch;
    render(<PublicSite />);
    expect(fetch).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Reject optional tracking' }));
    fireEvent.click(screen.getByRole('link', { name: /capabilities/i }));
    expect(fetch).not.toHaveBeenCalled();
    expect(localStorage.getItem('erp-demo-tracking-consent')).toBe('rejected');

    fireEvent.click(screen.getByRole('button', { name: 'Allow optional tracking' }));
    await screen.findByRole('button', { name: 'Withdraw optional tracking consent' });
    fireEvent.click(screen.getByRole('link', { name: /capabilities/i }));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ action: 'grant' });
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toMatchObject({
      type: 'Product page',
      consent: true,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Withdraw optional tracking consent' }));
    expect(localStorage.getItem('erp-demo-tracking-consent')).toBe('rejected');
    expect(localStorage.getItem('erp-demo-tracking-identifiers')).toBeNull();
  });

  it('submits a demo enquiry without tracking consent and reports success only after acceptance', async () => {
    const fetch = globalThis.fetch;
    render(<PublicSite />);
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Asha Rao' } });
    fireEvent.change(screen.getByLabelText('Business email'), {
      target: { value: 'asha@jewel.example' },
    });
    fireEvent.change(screen.getByLabelText('Store or company name'), {
      target: { value: 'Rao Jewellers' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Request a Demo' }));

    await screen.findByText(/your demo request has been received/i);
    const [url, options] = fetch.mock.calls[0];
    expect(url).toMatch(/\/demo-enquiries$/);
    expect(JSON.parse(options.body)).toMatchObject({
      name: 'Asha Rao',
      businessEmail: 'asha@jewel.example',
      companyName: 'Rao Jewellers',
      trackingConsent: false,
    });
    expect(JSON.parse(options.body)).not.toHaveProperty('visitorId');
    expect(localStorage.getItem('erp-demo-tracking-identifiers')).toBeNull();
  });

  it('submits without tracking data if analytics consent registration fails', async () => {
    localStorage.setItem('erp-demo-tracking-consent', 'accepted');
    const fetch = globalThis.fetch;
    fetch.mockImplementation(async (url) => {
      if (url.endsWith('/website/consent')) return { ok: false, status: 503 };
      return accepted;
    });
    render(<PublicSite />);
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Asha Rao' } });
    fireEvent.change(screen.getByLabelText('Business email'), {
      target: { value: 'asha@jewel.example' },
    });
    fireEvent.change(screen.getByLabelText('Store or company name'), {
      target: { value: 'Rao Jewellers' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Request a Demo' }));

    await screen.findByText(/your demo request has been received/i);
    expect(fetch.mock.calls.some(([url]) => url.endsWith('/website/consent'))).toBe(true);
    const [, options] = fetch.mock.calls.find(([url]) => url.endsWith('/demo-enquiries'));
    expect(JSON.parse(options.body)).toEqual({
      submissionId: expect.any(String),
      name: 'Asha Rao',
      businessEmail: 'asha@jewel.example',
      companyName: 'Rao Jewellers',
      phone: '',
      message: '',
      trackingConsent: false,
    });
  });
});
