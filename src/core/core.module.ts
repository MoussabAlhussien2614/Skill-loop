import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';
import { envSchema, type Env } from '../config/env.validation.js';
import { databaseOptions } from '../database/database.options.js';

/**
 * App-wide infrastructure: validated configuration and the database
 * connection. Import it once, in AppModule.
 */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validationSchema: envSchema }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        databaseOptions(config.get('DATABASE_URL', { infer: true })),
    }),
    // Runs @Cron jobs (payment expiry now, booking jobs later).
    ScheduleModule.forRoot(),
  ],
})
export class CoreModule {}
