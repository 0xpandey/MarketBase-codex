import { describe, expect, it, vi } from 'vitest';
import { createEmployeeDirectory } from './employeeDirectory.js';

describe('employee directory', () => {
  it('lists only active Sales Managers through the identity repository contract', async () => {
    const session = { id: 'conversion-session' };
    const users = { findActiveSalesManagers: vi.fn().mockResolvedValue([{ id: 'manager-1' }]) };
    const directory = createEmployeeDirectory({ users });

    await expect(directory.listActiveSalesManagers(session)).resolves.toEqual([
      { id: 'manager-1' },
    ]);
    expect(users.findActiveSalesManagers).toHaveBeenCalledWith(session);
  });
});
