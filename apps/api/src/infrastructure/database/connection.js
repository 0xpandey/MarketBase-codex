import mongoose from 'mongoose';
import { env } from '../../config/env.js';

export const database = Object.freeze({
  async connect(uri = env.MONGODB_URI) {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
    return mongoose.connection;
  },

  async disconnect() {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  },

  isReady() {
    return mongoose.connection.readyState === 1;
  },
});
