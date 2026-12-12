import { describe, expect, it, vi } from 'vitest';
import { DashboardAccessError, createDashboardService } from './dashboard.js';

function setup() {
  const companySummary = vi.fn(async () => ({ total: 0 }));
  const companyIds = vi.fn(async () => []);
  const contacts = vi.fn(async () => 0);
  const leads = vi.fn(async () => ({
    total: 0,
    byStage: [],
    bySource: [],
    createdInPeriod: 0,
    createdInPreviousPeriod: 0,
  }));
  const activities = vi.fn(async () => ({ intent: { highIntent: 0 }, website: {} }));
  const tasks = vi.fn(async () => ({ byStatus: {}, createdInPeriod: 0, completedInPeriod: 0 }));
  const campaigns = vi.fn(async () => ({}));
  const enquiries = vi.fn(async () => ({}));
  const employees = vi.fn(async () => []);
  return {
    service: createDashboardService({
      companies: { dashboardSummary: companySummary, dashboardCompanyIds: companyIds },
      contacts: { dashboardCount: contacts },
      leads: { dashboardSummary: leads },
      activities: { dashboardData: activities },
      tasks: { dashboardSummary: tasks },
      campaigns: { dashboardSummary: campaigns },
      enquiries: { marketingSummary: enquiries },
      employeeDirectory: { listEmployees: employees },
    }),
    spies: {
      companySummary,
      companyIds,
      contacts,
      leads,
      activities,
      tasks,
      campaigns,
      enquiries,
      employees,
    },
  };
}

describe('dashboard authorization', () => {
  it('rejects an unknown role before querying or aggregating', async () => {
    const { service, spies } = setup();
    await expect(
      service.dashboard({
        actor: { userId: 'x', role: 'Unknown' },
        from: new Date(0),
        to: new Date(1),
      }),
    ).rejects.toBeInstanceOf(DashboardAccessError);
    expect(Object.values(spies).every((spy) => spy.mock.calls.length === 0)).toBe(true);
  });

  it('does not request sales summaries for Marketing Managers', async () => {
    const { service, spies } = setup();
    await service.dashboard({
      actor: { userId: 'm', role: 'Marketing Manager' },
      from: new Date(0),
      to: new Date(1),
    });
    expect(spies.contacts).not.toHaveBeenCalled();
    expect(spies.leads).not.toHaveBeenCalled();
    expect(spies.companySummary).toHaveBeenCalledOnce();
    expect(spies.activities).toHaveBeenCalledOnce();
    expect(spies.campaigns).toHaveBeenCalledOnce();
  });
});
