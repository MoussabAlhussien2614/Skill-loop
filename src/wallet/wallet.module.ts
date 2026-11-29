import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module.js';
import { WelcomeService } from './welcome.service.js';

@Module({
  imports: [SettingsModule],
  providers: [WelcomeService],
  exports: [WelcomeService],
})
export class WalletModule {}