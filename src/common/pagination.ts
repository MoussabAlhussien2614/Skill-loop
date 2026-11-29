import { z } from 'zod';

/** `?page=1&pageSize=20` (SRS 16, OpenAPI PageMeta: pageSize 1-50). */
export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export type PageQuery = z.infer<typeof pageQuerySchema>;

export interface Page<T> {
  data: T[];
  meta: { page: number; pageSize: number; total: number };
}

export function pageOf<T>(data: T[], total: number, query: PageQuery): Page<T> {
  return { data, meta: { page: query.page, pageSize: query.pageSize, total } };
}

/** TypeORM `skip` / `take` for a page. */
export function skipTake(query: PageQuery): { skip: number; take: number } {
  return { skip: (query.page - 1) * query.pageSize, take: query.pageSize };
}
