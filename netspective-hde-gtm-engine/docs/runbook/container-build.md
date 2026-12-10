# Container build runbook

Spec FR-048 (task T135). Explains how to build the two images, run them, and check that they are healthy. Hosting is not decided yet (open question #16), so this page names no cloud or registry. Every value below is a placeholder: never put a real key or address in this repository.

## Images

| Image | Dockerfile | Contents | Port |
|---|---|---|---|
| `gtm-engine-api` | `docker/Dockerfile.api` | Fastify API and worker, one codebase. `APP_ROLE` (`http`, `worker` or `both`) picks the role | 3000 |
| `gtm-engine-web` | `docker/Dockerfile.web` | Next.js operator interface (`next build`, then `next start`) | 3001 |

The API has no compile step. It runs its TypeScript sources through `tsx`, which is installed from the root manifest. The build context of both images is the project root (`netspective-hde-gtm-engine/`). Each Dockerfile copies every workspace manifest, so `pnpm install --frozen-lockfile` sees the same lockfile as CI.

## Build

```text
cd netspective-hde-gtm-engine
docker build -f docker/Dockerfile.api -t gtm-engine-api .
docker build -f docker/Dockerfile.web -t gtm-engine-web .
```

A build fails when the lockfile does not match `package.json`. If that happens, run `pnpm install` locally, commit the updated lockfile, and build again.

## Run locally with Compose

```text
cp .env.example .env        # placeholders only; .env is git-ignored
docker compose -f docker/compose.yaml --env-file .env up -d                 # Postgres and Mailpit only
docker compose -f docker/compose.yaml --env-file .env --profile app up -d   # adds the API
docker compose -f docker/compose.yaml ps                                    # api shows "healthy" when ready
```

Data lives on interim SQLite (ADR-015). The file is `GTM_SQLITE_PATH` (default `/data/gtm.db`, on the `api-data` volume). Migrations and reference data are applied at start-up.

## Health

Both the image's `HEALTHCHECK` and the Compose service check `GET /health/ready` (contract `specs/001-project-foundation/contracts/health.openapi.yaml`):

- `200 {"status":"ready"}` when the database, migrations, job queue and identity-provider keys are all fine.
- `503 {"status":"not_ready"}` naming the failing checks. It shows no error text, host names or versions.
- `GET /health/live` answers `200 {"status":"alive"}` as long as the process runs. Point an orchestrator's liveness probe there and its readiness probe at `/health/ready`.

## Production settings

With `NODE_ENV=production`, the API refuses to start until every one of these is set. It names the missing setting and never prints its value (`apps/api/src/config/index.ts`):

- `OIDC_ISSUER_URL` (https) and `OIDC_AUDIENCE`. `USE_FAKE_OIDC` and `USE_FAKE_PROVIDERS` must not be `true`.
- `QUARANTINE_ENCRYPTION_KEY`, `SUPPRESSION_HASH_KEY`, `DOWNLOAD_SIGNING_KEY` and `FORM_TOKEN_KEY`, from the platform's secret store.
- `LLM_PROVIDER` and `CALENDAR_PROVIDER` other than `fake`, and `PDF_RENDERER=playwright`. The API image does not yet install the Chromium binary that the Playwright renderer needs (open question #53).
- `DATABASE_URL` with `sslmode=require` or stricter. See [encryption.md](encryption.md) for transport and storage encryption.
- To send email: `EMAIL_SEND_ENABLED=true`, `EMAIL_PROVIDER=ses`, `UNSUBSCRIBE_SIGNING_KEY` and `PUBLIC_BASE_URL`.

The web image needs `API_BASE_URL` (https in production), `AUTH_SECRET`, `OIDC_ISSUER_URL`, `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET`.

## Verification record

| Date | What was checked | Result |
|---|---|---|
| 2026-12-10 | `pnpm --filter @gtm/web build` (the web image's build step) on a developer machine | Pass |
| 2026-12-10 | API start-up from source (`tsx apps/api/src/main.ts`) and `GET /health/ready`, through `pnpm dev` | See quickstart §1 |
| Not yet | `docker build` of both images and the Compose `--profile app` health check | Docker was not available where this was written. Run the steps above and add a row here |
