import { Module } from '@nestjs/common';
import { FEATURE_MODULES } from '../../app.module.js';
import { CoreWithoutSchedulerModule } from '../../core/core.module.js';

/**
 * The app's modules for the seed-demo-server script: the same features as AppModule,
 * without the scheduler (the script calls the jobs itself, in order, so no
 * @Cron job runs while it moves dates) and without HTTP.
 */
@Module({ imports: [CoreWithoutSchedulerModule, ...FEATURE_MODULES] })
export class DemoSeedModule {}
