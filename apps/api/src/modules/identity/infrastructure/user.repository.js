import { User } from './user.model.js';

export function createUserRepository(model = User) {
  return Object.freeze({
    async hasAdmin() {
      return model.exists({ role: 'Admin' });
    },
    async findByEmailForAuthentication(normalizedEmail) {
      return model.findOne({ normalizedEmail }).select('+passwordHash');
    },
    async findById(userId) {
      return model.findById(userId);
    },
    async createBootstrapAdmin(user) {
      return model.create(user);
    },
  });
}

export const userRepository = createUserRepository();
