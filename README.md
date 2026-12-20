# PreLegal

## Project Status

**🚧 Work in Progress**

This project is currently under active development. It is **not yet ready for
production use**.

- **Status:** In progress
- **Estimated completion:** Ready in **1 week**

Features, configuration, and documentation may change without notice while the
project is being completed. Check back soon for the first stable release.

## Architecture

- **Frontend** (`src/`): Angular 22 single-page app (Mutual NDA creator with live preview and Markdown/PDF export).
- **Backend** (`server/`): Express 5 API written in TypeScript and run directly by Node.js (native type stripping, no build step).
- **Database**: SQLite through Node's built-in `node:sqlite` module, with versioned migrations in `server/db.ts`. The default file is `data/prelegal.db` (created on first start, ignored by git). It is a temporary database for V1; the data access layer can be replaced later.
- **Templates**: the Common Paper markdown templates live in `templates/` and are indexed by `catalog.json`.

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
| `GET` | `/api/templates/:filename` | Raw markdown of a catalogued template |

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

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE) for
details. The legal document templates in `templates/` are licensed under
CC BY 4.0; see `templates/LICENSE.txt`.
