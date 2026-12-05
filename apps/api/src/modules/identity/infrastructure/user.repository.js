import { User } from './user.model.js';

export function createUserRepository(model = User) {
  return Object.freeze({
    async hasAdmin() {
      return model.exists({ role: 'Admin' });
    },
    async findByEmailForAuthentication(normalizedEmail) {
      return model.findOne({ normalizedEmail }).select('+passwordHash');
    },
    async findById(userId, session) {
      const query = model.findById(userId);
      if (session) query.session(session);
      return query;
    },
    async findByNormalizedEmail(normalizedEmail, session) {
      const query = model.findOne({ normalizedEmail });
      if (session) query.session(session);
      return query.lean();
    },
    async createInvitedEmployee(user, session) {
      const [created] = await model.create([user], session ? { session } : {});
      return created;
    },
    async activatePendingEmployee(userId, passwordHash, session) {
      const result = await model.updateOne(
        { _id: userId, status: 'pendingActivation' },
        { $set: { status: 'active', passwordHash } },
        session ? { session, runValidators: true } : { runValidators: true },
      );
      return result.modifiedCount;
    },
    async updateActivePassword(userId, passwordHash, session) {
      const result = await model.updateOne(
        { _id: userId, status: 'active' },
        { $set: { passwordHash } },
        session ? { session, runValidators: true } : { runValidators: true },
      );
      return result.modifiedCount;
    },
    async createBootstrapAdmin(user) {
      return model.create(user);
    },
  });
}

export const userRepository = createUserRepository();
