# PreLegal

## Project Status

**✅ V1 complete**

PreLegal drafts legal agreements from Common Paper standard templates. Pick a
document type, fill in the key terms, preview the completed agreement live, and
download it as Markdown or PDF.

- **Status:** V1 complete
- **Scope:** all 12 catalogued document types are supported (see [Supported documents](#supported-documents))

V1 is a client-side document generator backed by a small read-only API. It is
not intended for production use as-is: user accounts, authentication, and
document persistence are out of scope for V1 (see [Out of scope for V1](#out-of-scope-for-v1)).

## Features

- **Document type picker** covering all 12 catalogued Common Paper agreements.
- **Mutual NDA creator** with a dedicated form for every Mutual NDA field, a
  "Load sample data" action, and a tabbed preview (Cover Page / Full Document /
  Standard Terms).
- **Schema-driven forms** for the other 10 agreements: each form renders the key
  terms and both parties' signature blocks, generates a cover page, and fills in
  the Common Paper template variables in the standard terms.
- **Live preview** of the completed document as you type.
- **Markdown and PDF download**; download buttons stay disabled until the form
  is valid. The PDF mirrors the preview styling (serif font, uppercase headings,
  tables) and renders nested clause lists and code blocks for every template.

## Supported documents

| Document | Template file |
| --- | --- |
| Mutual Non-Disclosure Agreement (MNDA) | `mutual-nda.md` + `mutual-nda-cover-page.md` |
| Cloud Service Agreement (CSA) | `cloud-service-agreement.md` |
| Service Level Agreement (SLA) | `service-level-agreement.md` |
| Data Processing Agreement (DPA) | `data-processing-agreement.md` |
| Design Partner Agreement | `design-partner-agreement.md` |
| Professional Services Agreement (PSA) | `professional-services-agreement.md` |
| Partnership Agreement | `partnership-agreement.md` |
| Business Associate Agreement (BAA) | `business-associate-agreement.md` |
| Software License Agreement | `software-license-agreement.md` |
| Pilot Agreement | `pilot-agreement.md` |
| AI Addendum | `ai-addendum.md` |

The full catalog (names, descriptions, filenames) is in [`catalog.json`](catalog.json).

## Architecture

- **Frontend** (`src/`): Angular 22 single-page app. The document definitions live
  in `src/app/models/document-catalog.ts`; the builders in
  `src/app/utils/document-builder.ts` (generic agreements) and
  `src/app/utils/nda-builder.ts` (Mutual NDA); the PDF renderer is
  `src/app/utils/pdf-export.ts`. Templates are loaded from the static
  `templates/` assets.
- **Backend** (`server/`): Express 5 API written in TypeScript and run directly by
  Node.js (native type stripping, no build step). It serves the API and, in
  production mode, the built Angular app with SPA fallback.
- **Database**: SQLite through Node's built-in `node:sqlite` module, with versioned
  migrations in `server/db.ts`. The default file is `data/prelegal.db` (created on
  first start, ignored by git). It is a temporary database for V1; the data access
  layer can be replaced later. Documents are generated client-side and are not
  persisted yet.
- **Templates**: the Common Paper markdown templates live in `templates/` and are
  indexed by `catalog.json`.

## Requirements

- Node.js 26+ (or 24.15+; the backend relies on native TypeScript execution and `node:sqlite`).

## Running the app

Install dependencies once:

```sh
npm install
```

Start the production-style stack (builds the Angular app when no build exists, then serves the web app and API together on <http://127.0.0.1:3000>):

```sh
npm start        # add `-- --rebuild` to force a frontend rebuild
npm stop         # stops the server
```

Start the development stack (API on port 3000, Angular dev server with live reload on <http://127.0.0.1:4200>; `/api` requests are proxied to the backend):

```sh
npm run dev
npm stop
```

Services run detached in the background; logs are written to `.prelegal/logs/` and pid files to `.prelegal/pids/`. Both are ignored by git.

Optional settings (`HOST`, `PORT`, `API_PORT`, `DATABASE_PATH`, `STATIC_DIR`) are documented in `.env.example`.

## API

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Service and database health check |
| `GET` | `/api/catalog` | List of available document templates (`catalog.json`) |
| `GET` | `/api/templates/:filename` | Raw markdown of a catalogued template (404 for uncatalogued names) |

Unknown `/api/*` routes return JSON 404 responses.

## Scripts

| Script | Purpose |
| --- | --- |
| `npm start` / `npm stop` | Start/stop the production-style stack (API + built web app) |
| `npm run dev` | Start the development stack (API + Angular dev server) |
| `npm run build` | Build the Angular app into `dist/prelegal/` |
| `npm test` | Run the Angular unit tests (Vitest) |
| `npm run test:server` | Run the backend and scripts tests (Node test runner) |
| `npm run test:all` | Run all test suites |
| `npm run typecheck:server` | Type-check the backend with `tsc` |

## Testing

- `npm test` — Angular unit tests (Vitest): 43 tests across 5 files covering the
  document builders, generic form, live preview, PDF export for all catalogued
  document types, and app integration.
- `npm run test:server` — backend and script tests (Node test runner): 17 tests.
- `npm run test:all` — runs both suites.
- `npm run typecheck:server` — type-checks the backend with `tsc`.

## Out of scope for V1

- Persisting, listing, or resuming drafts through the backend (the `documents`
  table has no API).
- The frontend consuming `/api/catalog` or `/api/templates/:filename` instead of
  the static template assets.
- User accounts, authentication, and production database hardening (SQLite is
  temporary for V1).

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE) for
details. The legal document templates in `templates/` are licensed under
CC BY 4.0; see `templates/LICENSE.txt`.
