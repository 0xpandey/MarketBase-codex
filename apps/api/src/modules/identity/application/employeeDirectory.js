export function createEmployeeDirectory({ users }) {
  return Object.freeze({
    async isActiveSalesRepresentative(userId, session) {
      return users.isActiveSalesRepresentative(userId, session);
    },
    async getSafeUserProjections(userIds) {
      return users.findSafeProjections(userIds);
    },
    async listActiveSalesRepresentatives() {
      return users.findActiveSalesRepresentatives();
    },
    async listActiveSalesManagers(session) {
      return users.findActiveSalesManagers(session);
    },
    async listEmployees() {
      return users.listEmployeeDirectory();
    },
    async getActiveEmployee(userId) {
      return users.findActiveEmployee(userId);
    },
    async getTaskAssigneeProjections(userIds) {
      return users.findTaskAssigneeProjections(userIds);
    },
  });
}
