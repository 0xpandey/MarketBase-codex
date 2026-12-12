import { User } from './user.model.js';

export function createUserRepository(model = User) {
  return Object.freeze({
    async hasAdmin() {
      return model.exists({ role: 'Admin' });
    },
    async findByEmailForAuthentication(normalizedEmail) {
      return model
        .findOne({ normalizedEmail })
        .select(
          '+passwordHash +mfa.secret +mfa.pendingSecret +mfa.verifiedAt +mfa.lastTotpTimeStep +mfa.recoveryCodeHashes',
        );
    },
    async findById(userId, session) {
      const query = model.findById(userId);
      if (session) query.session(session);
      return query;
    },
    async isActiveSalesRepresentative(userId, session) {
      const query = model.exists({ _id: userId, role: 'Sales Representative', status: 'active' });
      if (session) query.session(session);
      return Boolean(await query);
    },
    async findActiveEmployee(userId) {
      const user = await model.findOne({ _id: userId, status: 'active' }).select('_id role').lean();
      return user ? { id: String(user._id), role: user.role } : null;
    },
    async findTaskAssigneeProjections(userIds) {
      const users = await model
        .find({ _id: { $in: userIds } })
        .select('_id email role status')
        .lean();
      return users.map(({ _id, email, role, status }) => ({
        id: String(_id),
        email,
        role,
        status,
      }));
    },
    async findSafeProjections(userIds) {
      const users = await model
        .find({ _id: { $in: userIds } })
        .select('_id role')
        .lean();
      return users.map(({ _id, role }) => ({ id: String(_id), role }));
    },
    async findActiveSalesRepresentatives() {
      const users = await model
        .find({ role: 'Sales Representative', status: 'active' })
        .select('_id email')
        .sort({ email: 1, _id: 1 })
        .lean();
      return users.map(({ _id, email }) => ({ id: String(_id), email }));
    },
    async findActiveSalesManagers(session) {
      const query = model
        .find({ role: 'Sales Manager', status: 'active' })
        .select('_id')
        .sort({ _id: 1 })
        .lean();
      if (session) query.session(session);
      const users = await query;
      return users.map(({ _id }) => ({ id: String(_id) }));
    },
    async listEmployeeDirectory() {
      const users = await model
        .find({})
        .select('_id email role status')
        .sort({ email: 1, _id: 1 })
        .lean();
      return users.map(({ _id, email, role, status }) => ({
        id: String(_id),
        email,
        role,
        status,
      }));
    },
    async findByIdForAuthentication(userId) {
      return model.findById(userId).select('+mfa.secret +mfa.verifiedAt');
    },
    async findByIdForMfa(userId, session) {
      const query = model
        .findById(userId)
        .select(
          '+passwordHash +mfa.secret +mfa.pendingSecret +mfa.verifiedAt +mfa.lastTotpTimeStep +mfa.recoveryCodeHashes',
        );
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
    async storePendingMfaSecret(userId, encryptedSecret, session) {
      const updated = await model.findOneAndUpdate(
        {
          _id: userId,
          status: 'active',
          'mfa.verifiedAt': null,
          $or: [
            { role: 'Admin', 'mfa.status': 'required' },
            { role: { $ne: 'Admin' }, 'mfa.status': 'notEnabled' },
          ],
        },
        { $set: { 'mfa.pendingSecret': encryptedSecret } },
        { returnDocument: 'after', runValidators: true, session },
      );
      return updated;
    },
    async completeMfaEnrollment({
      userId,
      pendingCiphertext,
      encryptedSecret,
      timeStep,
      recoveryCodeHashes,
      now,
      session,
    }) {
      const updated = await model.findOneAndUpdate(
        {
          _id: userId,
          status: 'active',
          'mfa.pendingSecret.ciphertext': pendingCiphertext,
          'mfa.verifiedAt': null,
          $or: [
            { role: 'Admin', 'mfa.status': 'required' },
            { role: { $ne: 'Admin' }, 'mfa.status': 'notEnabled' },
          ],
        },
        {
          $set: {
            'mfa.status': 'enrolled',
            'mfa.secret': encryptedSecret,
            'mfa.verifiedAt': now,
            'mfa.lastTotpTimeStep': timeStep,
            'mfa.recoveryCodeHashes': recoveryCodeHashes,
          },
          $unset: { 'mfa.pendingSecret': 1 },
        },
        { returnDocument: 'after', runValidators: true, session },
      );
      return updated;
    },
    async consumeTotpTimeStep({ userId, timeStep, session }) {
      const result = await model.updateOne(
        {
          _id: userId,
          status: 'active',
          'mfa.status': 'enrolled',
          'mfa.verifiedAt': { $ne: null },
          'mfa.secret.ciphertext': { $exists: true },
          $or: [{ 'mfa.lastTotpTimeStep': null }, { 'mfa.lastTotpTimeStep': { $lt: timeStep } }],
        },
        { $set: { 'mfa.lastTotpTimeStep': timeStep } },
        session ? { session } : {},
      );
      return result.modifiedCount;
    },
    async consumeRecoveryCode({ userId, codeHash, session }) {
      const result = await model.updateOne(
        {
          _id: userId,
          status: 'active',
          'mfa.status': 'enrolled',
          'mfa.verifiedAt': { $ne: null },
          'mfa.recoveryCodeHashes': codeHash,
        },
        { $pull: { 'mfa.recoveryCodeHashes': codeHash } },
        session ? { session } : {},
      );
      return result.modifiedCount;
    },
    async replaceRecoveryCodeHashes(userId, recoveryCodeHashes, session) {
      const result = await model.updateOne(
        {
          _id: userId,
          status: 'active',
          'mfa.status': 'enrolled',
          'mfa.verifiedAt': { $ne: null },
        },
        { $set: { 'mfa.recoveryCodeHashes': recoveryCodeHashes } },
        session ? { session } : {},
      );
      return result.modifiedCount;
    },
    async disableEmployeeMfa(userId, session) {
      const result = await model.updateOne(
        {
          _id: userId,
          role: { $ne: 'Admin' },
          status: 'active',
          'mfa.status': 'enrolled',
          'mfa.verifiedAt': { $ne: null },
        },
        {
          $set: { 'mfa.status': 'notEnabled' },
          $unset: {
            'mfa.secret': 1,
            'mfa.pendingSecret': 1,
            'mfa.verifiedAt': 1,
            'mfa.lastTotpTimeStep': 1,
            'mfa.recoveryCodeHashes': 1,
          },
        },
        session ? { session } : {},
      );
      return result.modifiedCount;
    },
    async createBootstrapAdmin(user) {
      return model.create(user);
    },
  });
}

export const userRepository = createUserRepository();
