import { User } from './user.model.js';

export function createUserRepository(model = User) {
  return Object.freeze({
    async hasAdmin() {
      return model.exists({ role: 'Admin' });
    },
    async createBootstrapAdmin(user) {
      return model.create(user);
    },
  });
}

export const userRepository = createUserRepository();
