import { Controller, Delete, HttpCode, Put, UploadedFile, UseInterceptors } from '@nestjs/common';
import { Permissions } from '../auth/authorization.decorators.js';
import { Permission } from '../auth/permissions.js';
import { type AuthUser, CurrentAuthUser } from '../auth/auth-user.js';
import type { Me } from '../users/me.mapper.js';
import { PhotoFileInterceptor, type UploadedPhoto } from './photo-file.interceptor.js';
import { ProfilePhotoService } from './profile-photo.service.js';

@Controller('me/photo')
export class PhotoController {
    constructor(private readonly photo: ProfilePhotoService) { }

    @Permissions(Permission.PROFILE_PHOTO_UPDATE)
    @Put() // 200 with the updated Me
    @UseInterceptors(PhotoFileInterceptor)
    set(@CurrentAuthUser() user: AuthUser, @UploadedFile() file: UploadedPhoto | undefined): Promise<Me> {
        return this.photo.set(user.id, file);
    }

    @Permissions(Permission.PROFILE_PHOTO_DELETE)
    @Delete()
    @HttpCode(204)
    remove(@CurrentAuthUser() user: AuthUser): Promise<void> {
        return this.photo.remove(user.id);
    }
}