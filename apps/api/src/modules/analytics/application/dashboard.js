const reportingRoles = ['Admin', 'Sales Manager', 'Sales Representative', 'Marketing Manager'];

export class DashboardAccessError extends Error {
  constructor() {
    super('This action is not permitted.');
    this.name = 'DashboardAccessError';
  }
}

export function createDashboardService({
  companies,
  contacts,
  leads,
  activities,
  tasks,
  campaigns,
  enquiries,
  employeeDirectory,
  clock = () => new Date(),
}) {
  async function overview({ actor, from, to }) {
    if (!reportingRoles.includes(actor.role)) throw new DashboardAccessError();
    const duration = to.getTime() - from.getTime();
    const previousFrom = new Date(from.getTime() - duration);
    const previousTo = from;
    const data = {
      period: {
        from,
        to,
        previousFrom,
        previousTo,
        metricBasis: 'timestamp activity; not a historical snapshot',
      },
      currentState: {},
      periodActivity: {},
    };
    const companySummary = await companies.dashboardSummary({ actor });
    data.currentState.companies = companySummary;
    const companyIds = await companies.dashboardCompanyIds({ actor });

    if (actor.role !== 'Marketing Manager') {
      data.currentState.contacts = {
        total: await contacts.dashboardCount({
          companyIds: actor.role === 'Sales Representative' ? companyIds : undefined,
        }),
      };
      const [leadSummary, activitySummary] = await Promise.all([
        leads.dashboardSummary({ actor, from, to, previousFrom, previousTo }),
        activities.dashboardData({ actor, from, to, now: clock() }),
      ]);
      data.currentState.leads = {
        total: leadSummary.total,
        byStage: leadSummary.byStage,
        bySource: leadSummary.bySource,
        ...(actor.role === 'Sales Manager' || actor.role === 'Admin'
          ? { workload: leadSummary.byAssignee }
          : {}),
      };
      data.periodActivity.leadsCreated = {
        current: leadSummary.createdInPeriod,
        previous: leadSummary.createdInPreviousPeriod,
      };
      data.currentState.activities = activitySummary.manualActivities;
      data.periodActivity.activitiesCompleted = {
        current: activitySummary.manualActivities.completedInPeriod,
      };
      data.currentState.buyingIntent = activitySummary.intent;
      data.currentState.highIntentAccounts = activitySummary.intent.highIntent;
      if (activitySummary.website) {
        data.periodActivity.websiteEngagement = activitySummary.website;
      }
    } else {
      const activitySummary = await activities.dashboardData({ actor, from, to, now: clock() });
      data.currentState.buyingIntent = activitySummary.intent;
      data.currentState.highIntentAccounts = activitySummary.intent.highIntent;
      data.periodActivity.websiteEngagement = activitySummary.website;
    }

    const taskSummary = await tasks.dashboardSummary({ actor, from, to, now: clock() });
    data.currentState.tasks = taskSummary;
    data.periodActivity.tasks = {
      created: taskSummary.createdInPeriod,
      completed: taskSummary.completedInPeriod,
    };
    if (actor.role === 'Admin' || actor.role === 'Sales Manager') {
      data.currentState.tasks.workload = taskSummary.byAssignee;
    }

    if (actor.role === 'Admin' || actor.role === 'Marketing Manager') {
      const [campaignSummary, enquirySummary] = await Promise.all([
        campaigns.dashboardSummary({ actor }),
        enquiries.marketingSummary(),
      ]);
      data.currentState.campaigns = campaignSummary;
      data.currentState.enquiries = enquirySummary;
    } else if (actor.role === 'Sales Manager') {
      data.currentState.enquiries = await enquiries.marketingSummary();
    }

    if (actor.role === 'Admin') {
      const employees = await employeeDirectory.listEmployees();
      data.currentState.employees = {
        total: employees.length,
        byRole: Object.fromEntries(
          ['Admin', 'Sales Manager', 'Sales Representative', 'Marketing Manager'].map((role) => [
            role,
            employees.filter((employee) => employee.role === role).length,
          ]),
        ),
        byStatus: Object.fromEntries(
          [...new Set(employees.map((employee) => employee.status))].map((status) => [
            status,
            employees.filter((employee) => employee.status === status).length,
          ]),
        ),
      };
    }
    return data;
  }

  return Object.freeze({ dashboard: overview, report: overview });
}
