import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { databaseOptions } from './database.options.js';
import {
  seedDemoBookingHistory,
  verifyDemoBookingHistoryTarget,
} from './demo/demo-booking-history.js';

async function main() {
  const target = {
    confirmation: process.env.DEMO_BOOKING_HISTORY_CONFIRM,
    database: process.env.DEMO_BOOKING_HISTORY_DATABASE,
  };
  verifyDemoBookingHistoryTarget(target);
  const url = process.env.DATABASE_URL;
  if (!url)
    throw new Error(
      'DATABASE_URL must be supplied by the dedicated demo environment.',
    );

  // Even UUID extension setup must wait for an operator-run migration, not this seed.
  const source = new DataSource({
    ...databaseOptions(url),
    installExtensions: false,
  });
  await source.initialize();
  try {
    const count = await seedDemoBookingHistory(source, target);
    console.log(`Demo booking history: ${count} bookings created.`);
  } finally {
    await source.destroy();
  }
}

try {
  await main();
} catch (error) {
  console.error(
    `Demo booking history failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
}
