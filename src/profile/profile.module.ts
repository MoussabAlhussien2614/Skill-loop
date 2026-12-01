import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { WalletModule } from '../wallet/wallet.module.js';
import { MeController } from './me.controller.js';
import { ProfileService } from './profile.service.js';

@Module({
    imports: [UsersModule, WalletModule],
    controllers: [MeController],
    providers: [ProfileService],
    exports: [ProfileService],
})
export class ProfileModule { }