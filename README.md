# workout-backend

HTTP API for the workout program: serves the weekly plans (Plan A / Plan B) and
persists a per-device, per-week completion checklist.

The full contract lives in [plan/SPEC.md](plan/SPEC.md). This README is the
operational summary.

## Stack

Node 22 · Hono 5 · Drizzle ORM (Neon HTTP driver) · TypeScript 7 · Vitest.
No build step — Vercel compiles the Hono entrypoint (`src/index.ts`) directly.

## Local development

```bash
npm install
npm run dev        # http://localhost:3000
```

`npm run dev` loads `.env` if present. With no `DATABASE_URL` it uses an
in-memory repository, so progress writes are lost on restart; `/health` reports
`"storage": "memory"` in that case.

```bash
curl localhost:3000/health
curl localhost:3000/api/v1/plans
```

To use a real database locally, put the connection string in `.env`:

```
DATABASE_URL=postgres://...
```

Then create the table once:

```bash
npm run db:push
```

`db:push` is the v1 bootstrap. Switch to `drizzle-kit generate` + `migrate` once
there is production data a `push` could drop.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Node dev server with `--watch` and `.env` loading |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest suite (the DB test skips without `DATABASE_URL`) |
| `npm run db:push` | Apply the schema to `DATABASE_URL` |
| `npm run db:studio` | Drizzle Studio |

Run the DB test against a Neon branch, never production:

```bash
DATABASE_URL=<branch-url> npm test
```

## API

Base path is `/`. Errors share one shape except `/health`:

```json
{ "error": { "code": "INVALID_DEVICE_ID", "message": "..." } }
```

| Method & path | Headers / query | Purpose |
|---|---|---|
| `GET /health` | — | `{"status":"ok","storage":"postgres"}`; `503` if the DB ping fails |
| `GET /api/v1/plans` | — | The two plans and their 7 days each |
| `GET /api/v1/progress` | `X-Device-Id`, `?weekStart=YYYY-MM-DD` | Completed day ids for that device and week |
| `PUT /api/v1/progress/:dayId` | `X-Device-Id`, body `{weekStart, completed}` | Idempotent set; `completed:false` keeps the row, GET omits it |
| `DELETE /api/v1/progress` | `X-Device-Id`, `?weekStart=YYYY-MM-DD` | Reset that device's week |

Rules:

- `X-Device-Id`: `[A-Za-z0-9_-]{16,64}`. Required on all `/progress` routes.
- `weekStart`: a real Monday. `GET`/`PUT` must fall within today − 56d …
  today + 14d (UTC); `DELETE` only requires a Monday.
- `dayId` must exist in either plan.
- A 4xx is final for clients; only 5xx and network errors are retried.

Progress writes are absolute (`PUT {completed:true|false}`), not toggles, so an
offline client can replay its queue safely.

## Deployment

Vercel detects the Hono app from `src/index.ts` (`export default app`); there is
no `vercel.json` and no `api/` directory. `.github/workflows/deploy.yml` runs
typecheck + tests, then `vercel build` / `vercel deploy --prebuilt --prod`.

Production checklist:

1. Set `DATABASE_URL` in the Vercel project (Production only — previews fall
   back to memory).
2. Run `npm run db:push` against that database once.
3. Deploy and verify `GET /health` reports `"storage":"postgres"`.

If `DATABASE_URL` is missing in production the app throws at startup on purpose
(failing loudly beats silently discarding writes). `@types/node` is a runtime
`dependencies` entry because Vercel installs with `NODE_ENV=production`, which
skips dev dependencies.

## Layout

```
src/
├─ index.ts                  # entry: wires the repo, default-exports the app
├─ createApp.ts              # routes + error handlers, repo injected
├─ dev.ts                    # local node server
├─ domain/                   # types, catalog content, repository port
├─ application/              # use cases (one-line delegations)
├─ infrastructure/           # env config, Drizzle/Neon and in-memory repos
└─ presentation/             # Hono routes and request validation
tests/                       # route, catalog, and DB tests
```
