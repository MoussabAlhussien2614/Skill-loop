import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Logger, type INestApplication } from '@nestjs/common';
import type { Request, Response } from 'express';

export const API_DOCS_PATH = '/api/docs';

export interface ApiDocsOptions {
  /** Defaults to process.env.NODE_ENV. */
  nodeEnv?: string;
  /** Folder holding swagger.html and openapi.json. Defaults to ./docs/openapi (git-ignored copy). */
  dir?: string;
}

/**
 * Serves the API contract for the frontend, outside the /api/v1 prefix:
 * GET /api/docs (the Swagger page, spec embedded) and
 * GET /api/docs/openapi.json (for typed-client generators).
 *
 * Only when NODE_ENV is not production AND both files exist; otherwise
 * nothing is registered (one log line when the files are missing). The files
 * are read on every request, so a re-copied contract shows without a restart.
 * Public (plain Express routes, before Nest's guards). Call before app.init().
 */
export function configureApiDocs(
  app: INestApplication,
  options: ApiDocsOptions = {},
): boolean {
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV;
  if (nodeEnv === 'production') return false;

  const dir = options.dir ?? join(process.cwd(), 'docs', 'openapi');
  const page = join(dir, 'swagger.html');
  const spec = join(dir, 'openapi.json');
  const logger = new Logger('ApiDocs');
  if (!existsSync(page) || !existsSync(spec)) {
    logger.warn(
      `API docs not served: ${page} or ${spec} is missing (copy docs/ to enable ${API_DOCS_PATH})`,
    );
    return false;
  }

  const http = app.getHttpAdapter();
  const serve = (file: string, contentType: string) => (_req: Request, res: Response) => {
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'no-store');
    res.end(readFileSync(file));
  };
  http.get(API_DOCS_PATH, serve(page, 'text/html; charset=utf-8'));
  http.get(`${API_DOCS_PATH}/openapi.json`, serve(spec, 'application/json; charset=utf-8'));
  logger.log(`API docs at ${API_DOCS_PATH}`);
  return true;
}
