import mongoose from 'mongoose';
import { config } from './env.js';

mongoose.set('strictQuery', true);

export async function connectDB(uri = config.mongoUri) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000, autoIndex: true });
  // Make sure every index (including unique/partial ones used for race protection) exists before serving.
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  if (!config.isTest) {
    const { host, port, name } = mongoose.connection;
    console.log(`MongoDB connected: ${host}:${port}/${name}`);
  }
  return mongoose.connection;
}

export async function disconnectDB() {
  await mongoose.disconnect();
}
