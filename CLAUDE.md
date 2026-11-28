@AGENTS.md

## Project context

- Architecture: **modular monolith** (one NestJS 12 app, one PostgreSQL database). Not microservices — do not split services, add a message broker, or introduce gRPC unless explicitly asked.
- Stack: native ESM (`"type": "module"`), TypeORM + `pg`, Zod for validation (env schema in `src/config/env.validation.ts`), Vitest.
- Not installed: Kafka, BullMQ/`@nestjs/schedule`, `@nestjs/microservices`, Redis. Treat them as new infrastructure (propose and confirm first).
- Project skills live in `.claude/skills/`. `nestjs-universe` holds engineering standards; the official `nestjs-*` skills hold the NestJS 12 API details.
