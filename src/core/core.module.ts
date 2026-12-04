import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';
import { envSchema, type Env } from '../config/env.validation.js';
import { databaseOptions } from '../database/database.options.js';

/** Validated configuration and the database connection. */
const infrastructure = [
  ConfigModule.forRoot({ isGlobal: true, validationSchema: envSchema }),
  TypeOrmModule.forRootAsync({
    inject: [ConfigService],
    useFactory: (config: ConfigService<Env, true>) =>
      databaseOptions(config.get('DATABASE_URL', { infer: true })),
  }),
];

/**
 * App-wide infrastructure: validated configuration, the database connection
 * and the scheduler. Import it once, in AppModule.
 */
@Module({
  imports: [
    ...infrastructure,
    // Runs the @Cron jobs (payment expiry, booking jobs, token cleanup).
    ScheduleModule.forRoot(),
  ],
})
export class CoreModule {}

/**
 * The same infrastructure without the scheduler, for one-off scripts
 * (seed-demo-server) that call the jobs themselves: no @Cron job runs in them.
 */
@Module({ imports: infrastructure })
export class CoreWithoutSchedulerModule {}
