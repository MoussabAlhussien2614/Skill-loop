import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { databaseOptions } from './database.options.js';

// The TypeORM CLI runs outside Nest, so load .env here (a missing file is fine
// when the variables come from the environment instead).
try {
  process.loadEnvFile();
} catch {
  // no .env file
}

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error('DATABASE_URL is not set');
}

export default new DataSource(databaseOptions(url));
