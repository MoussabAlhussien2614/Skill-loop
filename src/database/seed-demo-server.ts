/**
 * Fills the DEMO server with demo members, services and bookings in every
 * state (README, "Demo data on the demo server"). Run once, after the
 * migrations and seed-admin:
 *
 *   DEMO_SERVER_SEED_CONFIRM=yes node dist/database/seed-demo-server.js
 *
 * Unlike seed-demo (local development), it runs with NODE_ENV=production and
 * creates no admin: the admin decisions are made by the real one.
 *
 * Never on a server with real users: every demo account has the same public
 * password. It refuses to run twice (demo accounts already exist).
 */
if (process.env.DEMO_SERVER_SEED_CONFIRM !== 'yes') {
  console.error(
    'Refusing to run: this adds demo accounts with a PUBLIC password. Only for the demo server.\n' +
      'Set DEMO_SERVER_SEED_CONFIRM=yes to confirm.',
  );
  process.exit(1);
}

// No email may leave: the demo addresses can't receive mail, and SMTP would
// bounce them. An empty MAIL_HOST makes MailModule log instead of send. Set
// before the modules load, because ConfigModule reads the environment then.
process.env.MAIL_HOST = '';

const { NestFactory } = await import('@nestjs/core');
const { DemoSeedModule } = await import('./demo/demo-seed.module.js');
const { seedDemo } = await import('./demo/demo-seeder.js');

// Errors and warnings only: the emails the services would send are logged at "log" level.
const app = await NestFactory.createApplicationContext(DemoSeedModule, {
  logger: ['error', 'warn'],
});
try {
  const result = await seedDemo(app, (line) => console.log(line));
  if (result.status === 'skipped') {
    console.log(
      `Demo data already exists (${result.existingAccounts} demo accounts): nothing changed.\n` +
        'To start over on the demo server: empty the database, run the migrations, seed-admin, then seed-demo-server.',
    );
  } else {
    console.log(
      `\nDemo data ready. Password for every demo account: ${result.password}\n`,
    );
    if (!result.payments) {
      console.log('(No payments: PAYMENT_MODE is not simulated.)\n');
    }
    for (const a of result.accounts) {
      console.log(`${a.email.padEnd(32)} ${a.fullName}\n    ${a.notes}`);
    }
  }
} finally {
  await app.close();
}
