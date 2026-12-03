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
import { UserCategory } from './user-category.entity.js';
import { CategoriesModule } from '../categories/categories.module.js';
import { ProfileCategoriesController } from './profile-categories.controller.js';
import { ProfileCategoriesService } from './profile-categories.service.js';
import { StorageModule } from '../storage/storage.module.js';
import { PhotoController } from './photo.controller.js';
import { ProfilePhotoService } from './profile-photo.service.js';
import { ServicesModule } from '../services/services.module.js';
import { PublicProfileController } from './public-profile.controller.js';
import { PublicProfileService } from './public-profile.service.js';
import { User } from '../users/user.entity.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([User, UserLink, UserCategory]),
    UsersModule,
    WalletModule,
    SettingsModule,
    CategoriesModule,
    StorageModule,
    ServicesModule,
  ],
  controllers: [MeController, LinksController, ProfileCategoriesController, PhotoController, PublicProfileController],
  providers: [ProfileService, LinksService, ProfileCategoriesService, ProfilePhotoService, PublicProfileService],
  exports: [ProfileService, LinksService, ProfileCategoriesService],
})
export class ProfileModule { }