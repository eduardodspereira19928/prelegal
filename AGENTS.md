# Prelegal Project

## Overview

This is a SaaS product to allow users to draft legal agreements based on templates in the templates directory.
The available documents are covered in the catalog.json file in the project root, included here:

@catalog.json

## Development process

When instructed to build a feature:
1. Use your Atlassian tools to read the feature instructions from Jira
2. Thoroughly test the feature with unit tests and integration tests and fix any issues
3. Submit a PR using your github tools

## Technical design

The project must be developed with Angular version 22 or above.

## Current implementation status

**Stage:** V1 technical foundation is in place (KAN-5). The only working product feature is the Mutual NDA creator (KAN-1); the remaining catalogued document types are not implemented yet (KAN-6).

### Frontend (`src/`, Angular 22)
- Single-page Mutual NDA creator: reactive form with validation for all Mutual NDA fields, "Load sample data" action, and a tabbed live preview (Cover Page / Full Document / Standard Terms).
- Downloads the generated document as Markdown and PDF (jsPDF); download buttons stay disabled until the form is valid.
- Loads the Mutual NDA templates from the static `templates/` assets (`src/app/services/nda-templates.service.ts`), **not** from the backend API.
- No routing; the app has a single screen. No document saving or listing UI.

### Backend (`server/`, Express 5, TypeScript run directly by Node.js)
- `GET /api/health` — service and database status.
- `GET /api/catalog` — the 12 entries from `catalog.json`.
- `GET /api/templates/:filename` — raw markdown of a catalogued template (uncatalogued names return 404).
- JSON 404s for unknown `/api/*` routes; serves the built Angular app from `dist/prelegal/browser` with SPA fallback when a build exists.
- No authentication, no rate limiting, and no write endpoints.

### Database (`server/db.ts`, SQLite via `node:sqlite`)
- Temporary V1 database at `data/prelegal.db` (created on first start, WAL mode, gitignored).
- Versioned migrations table and an initial `documents` table (`draft` / `completed`, timestamps).
- The `documents` table is not yet exposed or used by any feature — documents are generated client-side and not persisted.

### Templates and catalog
- `catalog.json` indexes 12 Common Paper markdown templates in `templates/` (Mutual NDA Standard Terms + Cover Page, CSA, SLA, DPA, Design Partner Agreement, PSA, Partnership Agreement, BAA, Software License Agreement, Pilot Agreement, AI Addendum).
- Only the two Mutual NDA files are wired into the app; the other templates are available through the API/static assets but have no form or builder.

### Run scripts and configuration
- `npm start` / `npm stop` — production-style stack: API + built web app on <http://127.0.0.1:3000> (builds the frontend if no build exists; `-- --rebuild` forces it).
- `npm run dev` — API on port 3000 + Angular dev server on <http://127.0.0.1:4200> with `/api` proxied to the backend.
- Services run detached; pid files in `.prelegal/pids/` and logs in `.prelegal/logs/` (gitignored).
- Optional settings (`HOST`, `PORT`, `API_PORT`, `DATABASE_PATH`, `STATIC_DIR`) are documented in `.env.example`; defaults require no `.env`.
- Requires Node.js 26+ (or 24.15+).

### Tests
- `npm test` — Angular unit tests (Vitest): 14 tests across 3 files.
- `npm run test:server` — backend and script tests (Node test runner): 17 tests.
- `npm run test:all` — runs both suites.
- `npm run typecheck:server` — type-checks the backend with `tsc`.

### Not implemented yet
- Persisting, listing, or resuming drafts through the backend (the `documents` table has no API).
- Creators, forms, and exports for the other 11 catalogued document types.
- The frontend consuming `/api/catalog` or `/api/templates/:filename` instead of static assets.
- User accounts, authentication, and production database hardening (SQLite is temporary for V1).
