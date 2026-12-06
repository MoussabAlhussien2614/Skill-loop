import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Permissions, Public } from '../auth/authorization.decorators.js';
import { Permission } from '../auth/permissions.js';
import { z } from 'zod';
import { CurrentAuthUser, type AuthUser } from '../auth/auth-user.js';
import { RequireVerified } from '../auth/guards/index.js';
import type { Page } from '../common/pagination.js';
import type {
  CreateServiceResponse,
  ServiceCardResponse,
  ServiceResponse,
} from './services.responses.js';
import {
  createServiceSchema,
  searchServicesSchema,
  serviceStatusSchema,
  updateServiceSchema,
  type CreateServiceInput,
  type SearchServicesQuery,
  type ServiceStatusInput,
  type UpdateServiceInput,
} from './services.schemas.js';
import { ServicesSearchService } from './services-search.service.js';
import { ServicesService } from './services.service.js';

const serviceId = { schema: z.uuid() };

@Controller('services')
export class ServicesController {
  constructor(
    private readonly services: ServicesService,
    private readonly searchService: ServicesSearchService,
  ) {}

  /** Verified member (SRV-01). 201 with the gift points this request gave. */
  @RequireVerified()
  @Permissions(Permission.SERVICE_CREATE)
  @Post()
  create(
    @CurrentAuthUser() user: AuthUser,
    @Body({ schema: createServiceSchema }) body: CreateServiceInput,
  ): Promise<CreateServiceResponse> {
    return this.services.create(user.id, body);
  }

  /** Anyone, no login (SRCH-01): the same results for everyone. */
  @Public()
  @Get()
  search(
    @Query({ schema: searchServicesSchema }) query: SearchServicesQuery,
  ): Promise<Page<ServiceCardResponse>> {
    return this.searchService.search(query);
  }

  /** Anyone, no login. A malformed id is simply not found (the contract has only 404 here). */
  @Public()
  @Get(':id')
  get(@Param('id') id: string): Promise<ServiceResponse> {
    return this.services.getPublic(id);
  }

  /** Owner, verified (SRV-04). */
  @RequireVerified()
  @Permissions(Permission.SERVICE_UPDATE)
  @Patch(':id')
  update(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', serviceId) id: string,
    @Body({ schema: updateServiceSchema }) body: UpdateServiceInput,
  ): Promise<ServiceResponse> {
    return this.services.update(user.id, id, body);
  }

  /** Owner (SRV-06). */
  @Permissions(Permission.SERVICE_CHANGE_STATUS)
  @Patch(':id/status')
  changeStatus(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', serviceId) id: string,
    @Body({ schema: serviceStatusSchema }) body: ServiceStatusInput,
  ): Promise<ServiceResponse> {
    return this.services.changeStatus(user.id, id, body.status);
  }
}
