export function createEmployeeDirectory({ users }) {
  return Object.freeze({
    async isActiveSalesRepresentative(userId) {
      return users.isActiveSalesRepresentative(userId);
    },
  });
}
