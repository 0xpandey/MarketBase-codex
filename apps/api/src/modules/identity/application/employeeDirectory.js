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
    async listEmployees() {
      return users.listEmployeeDirectory();
    },
  });
}
