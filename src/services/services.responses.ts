import {
  toCategoryResponse,
  type CategoryResponse,
} from '../categories/categories.service.js';
import type {
  Complexity,
  ServiceType,
  SessionLevel,
} from '../pricing/pricing.constants.js';
import { toUserSummary, type UserSummary } from '../users/user-summary.js';
import type { Service } from './service.entity.js';
import type { ServiceStatus, SessionMode } from './services.constants.js';

/** OpenAPI `ServiceCard`: search results. Session fields are null for deliverables and the other way round. */
export interface ServiceCardResponse {
  id: string;
  title: string;
  type: ServiceType;
  category: CategoryResponse;
  customCategoryName: string | null;
  durationMinutes: number | null;
  level: SessionLevel | null;
  mode: SessionMode | null;
  deliveryDays: number | null;
  complexity: Complexity | null;
  pricePoints: number;
  ratingAvg: number;
  ratingCount: number;
  completedCount: number;
  provider: UserSummary;
}

/** OpenAPI `Service`: the full details. */
export interface ServiceResponse extends ServiceCardResponse {
  description: string;
  status: ServiceStatus;
  suggestedPoints: number;
  createdAt: Date;
  updatedAt: Date;
}

/** OpenAPI `CreateServiceResponse`: POST /services only. */
export interface CreateServiceResponse extends ServiceResponse {
  /** The first published service gift this request gave (3.8), 0 when none. */
  giftPoints: number;
}

/** A service loaded with its `provider` and `category`. */
export type ServiceWithRelations = Service &
  Required<Pick<Service, 'provider' | 'category'>>;

export function toServiceCard(
  service: ServiceWithRelations,
): ServiceCardResponse {
  return {
    id: service.id,
    title: service.title,
    type: service.type,
    category: toCategoryResponse(service.category),
    customCategoryName: service.customCategoryName,
    durationMinutes: service.durationMinutes,
    level: service.level,
    mode: service.mode,
    deliveryDays: service.deliveryDays,
    complexity: service.complexity,
    pricePoints: service.pricePoints,
    ratingAvg: service.ratingAvg,
    ratingCount: service.ratingCount,
    completedCount: service.completedCount,
    provider: toUserSummary(service.provider),
  };
}

export function toService(service: ServiceWithRelations): ServiceResponse {
  return {
    ...toServiceCard(service),
    description: service.description,
    status: service.status,
    suggestedPoints: service.suggestedPoints,
    createdAt: service.createdAt,
    updatedAt: service.updatedAt,
  };
}
