# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Contains a dual-provider AI proxy API server and a React frontend portal.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)
- **AI SDKs**: OpenAI v6, Anthropic v0.82
- **AI provider**: Replit AI Integrations (no user API key needed)

## Artifacts

### `artifacts/api-server` (API Server)
- Serves `/api/*` (health, etc.) and `/v1/*` (proxy endpoints)
- **Proxy routes** (`artifacts/api-server/src/routes/proxy.ts`):
  - `GET /v1/models` — returns all available models (requires Bearer token)
  - `POST /v1/chat/completions` — OpenAI-compatible endpoint; routes by model prefix
  - `POST /v1/messages` — Anthropic Messages native API; supports both Claude + OpenAI models
- **Auth**: `PROXY_API_KEY` secret as Bearer token
- **AI env vars** (auto-injected by Replit): `AI_INTEGRATIONS_OPENAI_BASE_URL`, `AI_INTEGRATIONS_OPENAI_API_KEY`, `AI_INTEGRATIONS_ANTHROPIC_BASE_URL`, `AI_INTEGRATIONS_ANTHROPIC_API_KEY`

### `artifacts/api-portal` (React Vite, previewPath: `/`)
- Dark-themed API connection guide
- Shows base URL, auth instructions, endpoints, model list, CherryStudio setup, curl example

## Proxy Models

**OpenAI**: gpt-5.2, gpt-5-mini, gpt-5-nano, o4-mini, o3  
**Anthropic**: claude-opus-4-6, claude-sonnet-4-6, claude-haiku-4-5

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.
