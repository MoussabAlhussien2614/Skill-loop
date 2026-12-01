import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { WalletModule } from '../wallet/wallet.module.js';
import { MeController } from './me.controller.js';
import { ProfileService } from './profile.service.js';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SettingsModule } from '../settings/settings.module.js';
import { LinksController } from './links.controller.js';
import { LinksService } from './links.service.js';
import { UserLink } from './user-link.entity.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([UserLink]),
    UsersModule,
    WalletModule,
    SettingsModule,
  ],
  controllers: [MeController, LinksController],
  providers: [ProfileService, LinksService],
  exports: [ProfileService, LinksService],
})
export class ProfileModule {}