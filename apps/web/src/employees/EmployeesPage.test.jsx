import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import EmployeesPage from './EmployeesPage.jsx';

describe('Admin employee directory', () => {
  afterEach(cleanup);
  it('loads employees and creates an invitation with an approved role', async () => {
    const auth = {
      request: vi
        .fn()
        .mockResolvedValueOnce({
          employees: [
            { id: '1', email: 'rep@example.test', role: 'Sales Representative', status: 'active' },
          ],
        })
        .mockResolvedValueOnce({
          user: { email: 'new@example.test' },
          invitationToken: 'one-time',
          expiresAt: '2026-12-09T00:00:00.000Z',
        })
        .mockResolvedValueOnce({ employees: [] }),
    };
    render(<EmployeesPage auth={auth} />);
    expect(await screen.findAllByText('rep@example.test')).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Work email'), {
      target: { value: 'new@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'Marketing Manager' } });
    fireEvent.click(screen.getByRole('button', { name: 'Invite employee' }));
    await waitFor(() =>
      expect(auth.request).toHaveBeenCalledWith('/users', {
        method: 'POST',
        body: { email: 'new@example.test', role: 'Marketing Manager' },
      }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent(/Invitation created/);
    expect(screen.getByText(/#activate=one-time/)).toBeTruthy();
  });

  it('creates a one-time reset link only for active employees through the existing Admin contract', async () => {
    const auth = {
      request: vi
        .fn()
        .mockResolvedValueOnce({
          employees: [
            {
              id: 'active-1',
              email: 'rep@example.test',
              role: 'Sales Representative',
              status: 'active',
            },
            {
              id: 'pending-1',
              email: 'new@example.test',
              role: 'Sales Manager',
              status: 'pendingActivation',
            },
          ],
        })
        .mockResolvedValueOnce({
          resetToken: 'one-time-reset',
          expiresAt: '2026-12-09T00:30:00.000Z',
        }),
    };
    render(<EmployeesPage auth={auth} />);

    const resetButtons = await screen.findAllByRole('button', { name: 'Reset password' });
    expect(resetButtons).toHaveLength(1);
    fireEvent.click(resetButtons[0]);

    await waitFor(() =>
      expect(auth.request).toHaveBeenCalledWith('/users/active-1/password-resets', {
        method: 'POST',
        body: {},
      }),
    );
    expect(await screen.findByText(/Password reset link created/)).toHaveAttribute(
      'role',
      'status',
    );
    expect(screen.getByText(/#reset=one-time-reset/)).toBeInTheDocument();
    expect(screen.getByText(/shown only now/)).toBeInTheDocument();
  });
});
