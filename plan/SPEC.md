# workout-backend — Specification

**Status:** approved to build · **Date:** 2026-12-12
**Consumers:** `workout-mobile/` (KMP), optionally `program-latihan.html`
**Sources:** `../implementation_plan.md`, `../Handover.md`, `../program-latihan.html` (content of record)

---

## 1. Scope

Two jobs, nothing else:

1. **Serve the program.** Read-only workout plans (Plan A / Plan B) so the program can change without an app update. The app also bundles a snapshot — the network is an update path, never a requirement to render.
2. **Persist the checklist.** Per-device, per-week completion flags for each day, with reset.

### Non-goals (v1)
No user accounts, no login, no plan editing, no workout logging (reps/weights actually lifted), no analytics, no notifications, no multi-device merge, no nutrition tracking. See §12 for the explicit skip list and why.

---

## 2. Decisions

| # | Decision | Why |
|---|---|---|
| D1 | **Zero-config Vercel Hono.** Entry at `src/index.ts`, `export default app`. No `vercel.json`, no `@hono/vercel`, no `api/` rewrite. | Vercel detects Hono 5 natively (`vercel.com/docs/frameworks/backend/hono`). Adapters were split out of `hono` in v5, so `api/index.ts` + rewrites is now the *more* moving parts, not fewer. |
| D2 | **Plans are code, not rows.** A static TS catalog. No `plans` table, no migrations for content. | Content changes ~never. A DB table would add a seeder, a migration, and a query path for zero benefit. |
| D3 | **Only progress is persisted.** One table, natural composite PK. | It is the only mutable state in the system. |
| D4 | **Client sends `weekStart`; the server never computes a week.** | The user is in WIB (UTC+7). A server on UTC would move the week boundary to Sunday 17:00 local — the checklist would reset mid-Sunday. The client derives Monday from the device's local date (`TimeZone.currentSystemDefault()`), never from UTC. |
| D5 | **Set absolute state, never toggle.** `PUT … {completed: true|false}` | The mobile app replays a queue of offline writes. A toggle that is retried twice silently reverts. An absolute set is idempotent, so replay is safe and needs no server-side conflict logic. |
| D6 | **Last-write-wins, no versioning.** | One device owns a device id. LWW is correct under that assumption and costs nothing. |
| D7 | **`X-Device-Id` is required → 400 if missing.** *(deviates from `implementation_plan.md`, which defaults to `"default-user"`)* | A silent default bucket means a broken client happily writes another client's data. There is nothing to migrate, so fail loudly. |
| D8 | **In-memory repo only outside production.** In production (`VERCEL_ENV=production`), a missing `DATABASE_URL` throws at startup. | Falling back silently in prod = every write vanishes on cold start. Data loss is the one shortcut not taken. |
| D9 | **No DTO layer.** Domain models are the wire shape. *(deviates from `implementation_plan.md`)* | A separate DTO set would be two identical type declarations plus a mapper that copies fields. Add DTOs when the wire shape actually diverges from the domain. |
| D10 | **No zod.** Hand-written guards at the route boundary. | Inputs are three fields from a closed set (device id regex, ISO Monday, known `dayId`). A whitelist check against the catalog is stricter than a schema and is 20 lines. |
| D11 | **Table stores `completed` as a column**, not delete-on-false. | One upsert statement instead of branch + delete. GET filters `completed = true`. |

---

## 3. Domain model

Pure TS, no imports from other layers. This is also the JSON contract (§5).

```ts
// src/domain/model/workout.ts
export type PlanId = "A" | "B";
export type Load = "bodyweight" | "light" | "medium" | "heavy";
export type DayKind = "strength" | "run" | "rest";

export type ExerciseId =
  | "bicepcurl" | "calfraises" | "deadbug" | "floorpress" | "gobletsquat"
  | "jumpingjacks" | "lateralraise" | "mountainclimbers" | "plank" | "pushup"
  | "rdl" | "reverselunge" | "row" | "shoulderpress" | "sideplank" | "swing"
  | "thruster" | "tricepext";

export interface Amount {
  min: number;
  max: number;                 // max >= min; equal for a fixed count
  unit: "reps" | "seconds";
  perSide: boolean;            // the HTML "/kaki" and "/sisi" cells
}

export interface Exercise {
  id: ExerciseId;              // §4.2 — the mobile canvas dispatches on this
  name: string;                // display name, Indonesian/English as in the HTML
  cue: string;                 // one-line technique note
  load: Load;                  // structured best effort
  loadLabel: string;           // verbatim tag: "Berat", "1 DB Berat", "Sedang / BW"
  sets: number | null;         // null = one set per round, see DayWorkout.rounds
  amount: Amount | null;       // null = the prescription is a round count ("6 ronde")
  prescription: string;        // verbatim set/reps cell: "3 × 6–8 rep", "10 rep/sisi", "6 ronde"
  restSeconds: number;         // upper bound of the HTML range
}

export interface RoundCount {
  min: number;
  max: number;                 // equal when the source gives one number
}

export interface DayWorkout {
  id: string;                  // "a-senin" … "b-minggu" (stable, matches the HTML)
  weekday: 1 | 2 | 3 | 4 | 5 | 6 | 7;  // 1 = Monday
  name: string;                // "Senin"
  label: string;               // "Upper Body & Core" — badge text as shown
  timeLabel: string;           // "Pagi • 30 Menit" — display copy, not structured
  minutes: number | null;      // 30, 60, or null for flexible/rest
  kind: DayKind;
  summary: string | null;      // the day's <p>; run/rest days only
  footer: string | null;       // warm-up/cool-down or round instruction; strength days only
  rounds: RoundCount | null;   // circuit days only (a-kamis)
  exercises: Exercise[];       // empty for run/rest days
}

export interface WorkoutPlan {
  id: PlanId;
  label: string;
  days: DayWorkout[];          // exactly 7, weekday 1..7
}

export interface WeekProgress {
  weekStart: string;           // "YYYY-MM-DD", always a Monday
  completedDayIds: string[];   // subset of the catalog's day ids
}
```

```ts
// src/domain/port/ProgressRepository.ts
export interface ProgressRepository {
  /** Completed day ids for one device + week. Empty array when none. */
  completedDayIds(deviceId: string, weekStart: string): Promise<string[]>;
  /** Idempotent upsert of one day's flag. */
  setCompleted(
    deviceId: string,
    weekStart: string,
    dayId: string,
    completed: boolean,
  ): Promise<void>;
  /** Deletes every day in the week for one device. */
  clearWeek(deviceId: string, weekStart: string): Promise<void>;
  /** Cheap liveness check for /health: `select 1` on Postgres, no-op in memory. */
  ping(): Promise<void>;
  readonly storage: "postgres" | "memory";
}
```

`src/domain/model/week.ts` — `isIsoMonday(s: string): boolean`, implemented as **parse as UTC, then round-trip**:

```ts
const d = new Date(`${s}T00:00:00Z`);
return /^\d{4}-\d{2}-\d{2}$/.test(s)
  && !Number.isNaN(d.getTime())          // 2026-13-01 → Invalid Date; toISOString() would throw
  && d.toISOString().slice(0, 10) === s  // rejects 2026-02-30 (JS rolls it to Mar 2)
  && d.getUTCDay() === 1;
```

Two traps this avoids, both real in WIB (UTC+7): `new Date(2026, 11, 7)` is local midnight, so `getUTCDay()` is **0** and every real Monday is rejected; and `new Date("2026-02-30")` rolls forward to `2026-03-02`, which *is* a Monday, so an impossible date passes and dies in Postgres. Never switch to `getDay()` or to the `(y, m, d)` constructor. The `isNaN` guard is load-bearing too — the regex accepts `2026-13-01`, that parses to an Invalid Date, and `toISOString()` throws `RangeError` (a 500, not a 400).

---

## 4. Content of record

### 4.1 Days

Exactly 14 day ids. Both plans cover 7 weekdays; **the plan id is encoded in the day id**, so progress needs no plan column.

| Plan A (rain) | Plan B (clear) |
|---|---|
| `a-senin` Upper Body & Core | `b-senin` Lower Body & Core |
| `a-selasa` Lower Body & Fat-Burn | `b-selasa` Upper Body Strength |
| `a-rabu` Rest / Active Recovery | `b-rabu` Lari 5 km |
| `a-kamis` Full Body Dumbbell Circuit | `b-kamis` Rest / Active Recovery |
| `a-jumat` Upper Body & Conditioning | `b-jumat` Upper, Core & Light Conditioning |
| `a-sabtu` Lari 5 km | `b-sabtu` Lari 5 km |
| `a-minggu` Full Rest Day | `b-minggu` Full Rest Day |

Note: Saturday's run appears in both plans as separate ids. That is intentional — the HTML keeps two independent checklists and only one plan is followed per week.

Plan-level copy comes from the tab buttons, verbatim: `WorkoutPlan.label` is `"Plan A: Rabu Tanpa Lari (Hujan)"` for `A` and `"Plan B: Rabu Jadi Lari (Cerah)"` for `B`.

### 4.2 Exercise ids (the 18 animation keys)

`bicepcurl`, `calfraises`, `deadbug`, `floorpress`, `gobletsquat`, `jumpingjacks`, `lateralraise`, `mountainclimbers`, `plank`, `pushup`, `rdl`, `reverselunge`, `row`, `shoulderpress`, `sideplank`, `swing`, `thruster`, `tricepext`

These are the keys of the `EXERCISES` map in `program-latihan.html` and must stay identical, because the mobile `ExerciseCanvas` dispatches on them. An `exerciseId` outside this set is a bug.

### 4.3 Transcription rules

Derive the catalog from `program-latihan.html` **once with a throwaway script**, then commit the literal. Do not hand-type 35 rows.

| HTML | Catalog |
|---|---|
| `class="ex-name"` text | `name`, minus leading list numbers (`"1. Dumbbell Thruster"` → `"Dumbbell Thruster"`) |
| `class="ex-note"` | `cue` |
| no `ex-note` (8 rows: the `b-selasa` and `b-jumat` tables) | `cue: ""` — the field is `string`, never `null` and never omitted |
| `weight-tag` text, verbatim | `loadLabel` |
| set/reps cell, verbatim | `prescription` — always; it is what the UI renders. `sets`/`amount` are derived from it for logic, never instead of it |
| `Bodyweight` / `Ringan` / `Sedang` / `Berat` | `load` = `bodyweight` / `light` / `medium` / `heavy` |
| `"1 DB Berat"`, `"1 DB Sedang"` | `load` = `heavy` / `medium`; `loadLabel` keeps `"1 DB …"` — one dumbbell, not a pair |
| `"Sedang / BW"` | `load` = `medium`; `loadLabel` keeps the bodyweight alternative |
| `"3 × 6–8 rep"` | `sets: 3`, `amount: {min: 6, max: 8, unit: "reps", perSide: false}` |
| `"3 × 12 rep"` | `sets: 3`, `amount: {min: 12, max: 12, unit: "reps", perSide: false}` |
| `"3 × 30–45 dtk"` | `sets: 3`, `amount: {min: 30, max: 45, unit: "seconds", perSide: false}` |
| `"3 × 10 rep/kaki"`, `"3 × 10 rep/sisi"` | as above with `perSide: true` |
| `"3 × 25–30 dtk/sisi"` | `sets: 3`, `amount: {min: 25, max: 30, unit: "seconds", perSide: true}` |
| `"10–12 rep"` with no `N ×` prefix | `sets: null` — the round count lives in the day footer → `day.rounds` |
| `"6 ronde"` | `sets: 6`, `amount: null` |
| `"45–60 dtk"` rest | `restSeconds: 60` (upper bound) |
| `"15–20 dtk"`, `"90 dtk (ulang)"` rest | `restSeconds: 20` / `90` (ignore the parenthetical) |
| `data-id`, `day-name`, `badge`, `day-time` | `id`, `name`, `label`, `timeLabel` |
| day `<p>` | `summary` — present on run/rest days only |
| `session-footer` | `footer`; on `a-kamis` also parse `"3–4 putaran"` → `rounds: {min: 3, max: 4}` |
| Exercise name variants (`"Push-Up / Incline Push-Up"`, `"Incline / Regular Push-Up"`) | one canonical `id` (`pushup`); the variant nuance stays in `name`/`cue` |

`minutes`: `30` for "30 Menit", `60` for "60 Menit", `null` for any label without a minute count — "Fleksibel", "Istirahat Total", "Pemulihan Kaki".
`kind`: `strength` if the day has an exercise table; `run` for the **three** 5 km days — `a-sabtu`, `b-rabu`, `b-sabtu`; `rest` otherwise. `b-rabu` is the easy one to miss: it is the Wednesday evening run that Plan B exists for, and it is neither Saturday nor in Plan A.

**These mappings are total, and the split is exact:** 7 days have a table + footer and no `<p>`; the other 7 have a `<p>` and no table. `rounds` is non-null only on `a-kamis`, which is also the only day whose exercises have `sets: null`. T3 enforces all of it.

**Catalog integrity is a test, not a promise** — see T3 in §10.

---

## 5. HTTP contract

Base URL: `https://<project>.vercel.app`. All responses JSON. All errors share one shape — **except `/health`**, which has its own body (§ below) because it reports status rather than rejecting a request:

```json
{ "error": { "code": "INVALID_WEEK_START", "message": "weekStart must be a Monday in YYYY-MM-DD" } }
```

| Code | Status |
|---|---|
| `INVALID_DEVICE_ID` | 400 |
| `INVALID_WEEK_START` | 400 |
| `UNKNOWN_DAY` | 400 |
| `INVALID_BODY` | 400 |
| `NOT_FOUND` | 404 |
| `INTERNAL` | 500 |

### `GET /health`

No auth. Used by deploy verification and by the app to show sync availability.

```json
{ "status": "ok", "storage": "postgres" }
```

When `storage` is `postgres`, the handler calls `repo.ping()` (`select 1`). If that fails it returns `503` with `{ "status": "degraded", "storage": "postgres", "db": "down" }` — without the query the endpoint would report `ok` while every progress call is failing, which is the one case it exists to catch.

### `GET /api/v1/plans`

No auth (content is not private). **Never required to render:** the app bundles a catalog snapshot and treats this as an update, so a fresh install on a plane still shows the program. The bundled copy is the fallback, not a cache.

```json
{
  "plans": [
    {
      "id": "A",
      "label": "Plan A: Rabu Tanpa Lari (Hujan)",
      "days": [
        {
          "id": "a-rabu",
          "weekday": 3,
          "name": "Rabu",
          "label": "Rest / Active Recovery",
          "timeLabel": "Fleksibel",
          "minutes": null,
          "kind": "rest",
          "summary": "Istirahat dari latihan beban. Cukup jalan santai 15–20 menit atau stretching ringan 10 menit untuk melancarkan aliran darah setelah kerja duduk.",
          "footer": null,
          "rounds": null,
          "exercises": []
        }
      ]
    }
  ]
}
```

Strength day, abridged (`a-senin`):

```json
{
  "id": "a-senin",
  "weekday": 1,
  "name": "Senin",
  "label": "Upper Body & Core",
  "timeLabel": "Pagi • 30 Menit",
  "minutes": 30,
  "kind": "strength",
  "summary": null,
  "footer": "Pemanasan 4 menit sebelum mulai • Pendinginan/stretching 4 menit setelah selesai.",
  "rounds": null,
  "exercises": [
    { "id": "pushup", "name": "Push-Up", "cue": "Berhenti 2 rep sebelum gagal; boleh knee push-up di set akhir", "load": "bodyweight", "loadLabel": "Bodyweight", "sets": 3, "amount": { "min": 6, "max": 8, "unit": "reps", "perSide": false }, "prescription": "3 × 6–8 rep", "restSeconds": 60 },
    { "id": "row", "name": "Dumbbell Bent-Over Row", "cue": "Punggung lurus, tarik siku ke belakang pinggang", "load": "heavy", "loadLabel": "Berat", "sets": 3, "amount": { "min": 10, "max": 12, "unit": "reps", "perSide": false }, "prescription": "3 × 10–12 rep", "restSeconds": 60 },
    { "id": "plank", "name": "Plank", "cue": "Kencangkan perut & bokong, leher netral", "load": "bodyweight", "loadLabel": "Bodyweight", "sets": 3, "amount": { "min": 30, "max": 45, "unit": "seconds", "perSide": false }, "prescription": "3 × 30–45 dtk", "restSeconds": 45 }
  ]
}
```

Circuit day, abridged (`a-kamis`, 2 of the source's 5 exercises) — the only day with `rounds` and per-exercise `sets: null`:

```json
{
  "id": "a-kamis",
  "weekday": 4,
  "name": "Kamis",
  "label": "Full Body Dumbbell Circuit",
  "timeLabel": "Pagi • 30 Menit",
  "minutes": 30,
  "kind": "strength",
  "summary": null,
  "footer": "Ulangi urutan 1–5 sebanyak 3–4 putaran. Istirahat 90 detik setelah selesai 1 putaran.",
  "rounds": { "min": 3, "max": 4 },
  "exercises": [
    { "id": "thruster", "name": "Dumbbell Thruster", "cue": "Squat lalu langsung dorong dumbbell ke atas kepala", "load": "medium", "loadLabel": "Sedang", "sets": null, "amount": { "min": 10, "max": 12, "unit": "reps", "perSide": false }, "prescription": "10–12 rep", "restSeconds": 20 },
    { "id": "swing", "name": "Dumbbell Swing", "cue": "Pegang 1 dumbbell dengan 2 tangan, ayunkan dari dorongan pinggul", "load": "heavy", "loadLabel": "1 DB Berat", "sets": null, "amount": { "min": 15, "max": 15, "unit": "reps", "perSide": false }, "prescription": "15 rep", "restSeconds": 20 }
  ]
}
```

`plansVersion` is deliberately absent: the app fetches this on each launch (about 10 KB). Add a version field only when the payload is big enough to cache — a hand-bumped string nobody remembers to bump serves stale content to every install.

### `GET /api/v1/progress?weekStart=2026-12-07`

Headers: `X-Device-Id: <16–64 chars, [A-Za-z0-9_-]>`

```json
{ "weekStart": "2026-12-07", "completedDayIds": ["a-senin", "a-selasa"] }
```

`weekStart` is required. Accepted window: `today − 56d` … `today + 14d` (bounds garbage, permits backfilling last month and pre-checking next week). `today` is the current **UTC** calendar date; a few hours of client clock skew never crosses a day-wide boundary. Unknown query keys are ignored.

### `PUT /api/v1/progress/:dayId`

Headers: `X-Device-Id`. Body:

```json
{ "weekStart": "2026-12-07", "completed": true }
```

Response `200`: `{ "weekStart": "2026-12-07", "dayId": "a-senin", "completed": true }`

Idempotent: repeated identical calls leave one row and the same response. `completed: false` writes the flag false (the row stays; GET omits it).

**A 4xx is final for the client.** The mobile queue discards a write answered with `INVALID_*` or `UNKNOWN_DAY`; only 5xx and network failures are retried. Retrying a rejected write forever is how one bad payload becomes a permanent sync loop.

### `DELETE /api/v1/progress?weekStart=2026-12-07`

Headers: `X-Device-Id` — **required; scoped to that device only.** This is the HTML's "Reset Checklist Minggu Ini".

Response `200`: `{ "weekStart": "2026-12-07" }`

No count is returned: the in-memory repository holds only completed days while the table also holds `completed = false` rows, so any number would differ between the two and mean nothing to the client.

### Validation rules

Scope note: the `X-Device-Id` rule applies to `/api/v1/progress*` only. `GET /plans` and `GET /health` never read the header — a guard mounted on all of `/api/*` would reject first launches and every `curl` in §11.

- `X-Device-Id`: `/^[A-Za-z0-9_-]{16,64}$/`. Missing or invalid → `INVALID_DEVICE_ID`.
- `weekStart`: `/^\d{4}-\d{2}-\d{2}$/`, a real date, and a Monday → else `INVALID_WEEK_START`. On `GET` and `PUT` it must also fall inside the window above (today − 56d … today + 14d); `DELETE` requires only the Monday, since deleting outside the window removes nothing.
- `dayId`: must exist in the catalog (either plan) → else `UNKNOWN_DAY`.
- Body: must be a JSON object with `weekStart: string` and `completed: boolean` → else `INVALID_BODY`. Wrap `c.req.json()` in try/catch: an unparsable body throws, and an unhandled throw becomes `INTERNAL` (500), which is the wrong answer *and* asks the client to retry.
- Unknown route → `NOT_FOUND` with the same error envelope (via `app.notFound`).
- Unhandled throw → `INTERNAL`, logged with the stack, message never echoed to the client (via `app.onError`).

---

## 6. Persistence

### Schema (`src/infrastructure/persistence/schema.ts`)

```ts
export const dayProgress = pgTable("day_progress", {
  deviceId:  text("device_id").notNull(),
  weekStart: date("week_start", { mode: "string" }).notNull(), // "YYYY-MM-DD"
  dayId:     text("day_id").notNull(),
  completed: boolean("completed").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.deviceId, t.weekStart, t.dayId] })]);
```

Bootstrap for v1: `drizzle-kit push`. Switch to `generate` + `migrate` the moment there is production data worth preserving (a `push` can drop columns).

Write path is one statement — required, because the Neon HTTP driver has no interactive transactions:

```ts
await db.insert(dayProgress).values({ deviceId, weekStart, dayId, completed })
  .onConflictDoUpdate({
    target: [dayProgress.deviceId, dayProgress.weekStart, dayProgress.dayId],
    set: { completed, updatedAt: new Date() },
  });
```

`clearWeek` deletes with an explicit `where` on `deviceId` + `weekStart`; it returns nothing.

### `drizzle.config.ts` (project root)

```ts
import { defineConfig } from "drizzle-kit";
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/infrastructure/persistence/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: process.env.DATABASE_URL! },
});
```

### Repository selection (`src/infrastructure/config/database.ts`)

```
DATABASE_URL set                 → DrizzleProgressRepository (neon-http)
unset + VERCEL_ENV != production → InMemoryProgressRepository  (Map keyed `${deviceId}|${weekStart}` → Set<dayId>)
unset + VERCEL_ENV == production → throw at startup  (D8)
```

`InMemoryProgressRepository` must be observably equivalent to the Postgres one for every API response: a `false` write is equivalent to absence, and `clearWeek` empties one device+week only. It exists for tests and `npm run dev` without a database; it is not a fallback.

`storage` and `ping()` on the repo are surfaced in `/health` so a misconfigured or dead database is visible in one request.

---

## 7. Layers

Dependency direction only ever points inward: `presentation → application → domain`, `infrastructure → domain` (implements the port). Domain imports nothing local.

```
.gitignore                                  # .env, node_modules, .vercel
drizzle.config.ts                           # drizzle-kit (§6)
vitest.config.ts                            # loads .env into the test env (§10)
src/
├─ createApp.ts                             # createApp({ repo }): Hono — routes + error handlers, no side effects
├─ index.ts                                 # entry: default-export the app; imports hono (load-bearing, see below)
├─ dev.ts                                   # 4-line node server for npm run dev
├─ domain/
│  ├─ model/workout.ts                      # §3 types
│  ├─ model/week.ts                          # isIsoMonday
│  ├─ content/workoutProgram.ts              # the 2 plans, literal
│  └─ port/ProgressRepository.ts
├─ application/
│  └─ workoutService.ts                     # 4 functions; split per use case when one grows a rule
├─ infrastructure/
│  ├─ config/env.ts                          # DATABASE_URL, VERCEL_ENV, prod guard
│  ├─ config/database.ts                     # driver + repo factory
│  ├─ persistence/schema.ts
│  ├─ persistence/DrizzleProgressRepository.ts
│  └─ persistence/InMemoryProgressRepository.ts
└─ presentation/
   ├─ routes/workoutRoutes.ts                # Hono sub-app, validation, error mapping
   └─ validation.ts                          # guards from §5
```

`createApp({ repo }): Hono` takes the repository as a parameter — that single seam is why the route tests need no database and why middleware (auth, CORS, rate limit) can be added later without touching the use cases. It lives in `createApp.ts`, **never in `index.ts`**: the entrypoint selects the real repository at module load, so the tests import `createApp.ts` and never trigger that wiring — which is also why the D8 guard can throw in production without breaking the test suite. `dev.ts` is the opposite case: it imports the wired default export from `index.ts`, because selecting the real repository from `.env` is exactly what `npm run dev` is for.

**Both file names are load-bearing on Vercel.** The Hono preset scans `app`, `index`, `server`, `src/app`, `src/index`, `src/server` in that order and keeps the first file whose *source text* imports `"hono"`; that file is deployed as the function. A factory named `src/app.ts` wins that slot and is deployed without a default export — the build succeeds and every request 500s. An `index.ts` that never names `hono` is not recognized at all (`No entrypoint found which imports hono`). Hence `createApp.ts` (not a candidate name) and a deliberate `import type { Hono } from "hono"` in `src/index.ts`: the detector reads source text, so a type-only import that `tsc` erases is what makes the deploy work. Do not remove it as unused.

**Where content lives:** `domain/content/` because the program *is* domain knowledge, and because D2 means it is code. It is the only non-type file in `domain/`.

The four use cases live in one file because each is a one-line delegation; a file that only forwards arguments is ceremony, not a layer. Split one out the moment it grows a rule of its own (for example "only allow the current plan").

```ts
// src/application/workoutService.ts
export const setDayCompletion =
  (repo: ProgressRepository) =>
  (deviceId: string, weekStart: string, dayId: string, completed: boolean) =>
    repo.setCompleted(deviceId, weekStart, dayId, completed);
```

---

## 8. Config & scripts

Runtime: Node 22 on Vercel Functions (default Fluid compute). `"type": "module"`.

| Env var | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | production only | Neon Postgres connection string — the `neon-http` driver only reaches Neon hosts |
| `VERCEL_ENV` | set by Vercel | `production` activates the D8 guard. Do **not** key the guard on `NODE_ENV` — CI, `npm i --production`, and some shells set it too, which makes `npm run dev` throw. |

`package.json`:

```json
{
  "type": "module",
  "scripts": {
    "dev":        "node --env-file-if-exists=.env --watch --experimental-strip-types src/dev.ts",
    "test":       "vitest run",
    "typecheck":  "tsc --noEmit",
    "db:push":    "drizzle-kit push",
    "db:studio":  "drizzle-kit studio"
  }
}
```

`src/dev.ts` is 4 lines (`serve({ fetch: app.fetch, port: 3000 })` from `@hono/node-server`); production never imports it. `vc dev` remains the way to verify the real Vercel runtime before deploying.

`--env-file-if-exists=.env` is not decoration: Node does not read `.env` on its own, so without it a local `DATABASE_URL` is invisible to `npm run dev`, the in-memory repo is selected silently, and every restart drops your rows while `drizzle-kit` (which does load `.env`) keeps writing to Neon. `/health` reporting `storage: "memory"` is the tell. `.env` holds the production connection string — it is in `.gitignore` and never committed.

Pinned: `hono ^5.0.1`, `@hono/node-server ^2.1.11`, `@neondatabase/serverless ^1.2.2`, `drizzle-orm ^0.45.4`, `drizzle-kit ^0.31.11`, `vitest ^5.1.2`, `typescript ^7.0.2`, `@types/node ^24`. `@types/node` is not optional: `types: ["node"]` plus `process.env` fail every `npm run typecheck` without it, and `@hono/node-server` does not bring it. If TS 7 rejects the config, drop to `5.9.3` — nothing else depends on it.

`tsconfig.json`: `target ES2022`, `module ESNext`, `moduleResolution bundler`, `strict`, `noUncheckedIndexedAccess`, `allowImportingTsExtensions`, `verbatimModuleSyntax`, `noEmit`, `types: ["node"]`. No build step: Vercel compiles the entrypoint.

**Relative imports carry the `.ts` extension** (`import { createApp } from "./createApp.ts"`). `npm run dev` runs Node's type stripping, and Node ESM does not guess file extensions — extensionless imports compile under `tsc` and then fail at runtime with `ERR_MODULE_NOT_FOUND`. `allowImportingTsExtensions` makes the two agree.

**Type-only imports must be written `import type`** (`verbatimModuleSyntax` enforces it). Node erases type annotations but does not elide imports, so a bare `import { ProgressRepository }` from an interface-only module passes `tsc` and Vitest — both elide it — and then dies in `npm run dev` with `SyntaxError: The requested module ... does not provide an export named 'ProgressRepository'`.

---

## 9. Deployment

1. `vercel link` in `workout-backend/` (root directory = the project root; no monorepo config needed).
2. Set `DATABASE_URL` in Vercel → Project → Environment Variables, **Production only**. A preview deployment would otherwise talk to the live table, and one "Reset Checklist" click on a throwaway URL would erase a real week. Without it, a preview does **not** throw: `VERCEL_ENV` is `preview`, so D8 is skipped and the in-memory repo runs — `/health` reports `storage: "memory"` and writes vanish on cold start. Harmless to real data, but do not mistake a preview for the database path. Use a Neon branch if you need a live preview.
3. `npm run db:push` once against the Neon database.
4. `vercel --prod`.
5. Verify `GET /health` returns `200` with `"storage": "postgres"` and `"status": "ok"`, and that a `PUT` survives a cold start. A `500` on every route including `/health` means `DATABASE_URL` was not set: the production guard throws at startup rather than falling back to memory.

**Fallback** if Vercel's framework detection misses the app (e.g. it refuses to treat the project as Hono): `npm i @hono/vercel`, add `api/index.ts` exporting `handle(app)` per method, plus `vercel.json` rewriting `/(.*)` → `/api`. Do not do this preemptively — it is strictly more configuration.

---

## 10. Test plan

Vitest. `vitest.config.ts` calls `process.loadEnvFile()` inside a try/catch before exporting the config — Vitest autoloads only `VITE_*` variables, so without this T16 silently skips even when `.env` has `DATABASE_URL`; the try/catch keeps a checkout without `.env` (CI) green. Route tests import `createApp` from `./createApp.ts` (not `./index.ts` — that module wires the real repository on load) and call `app.request(...)` against `createApp({ repo: new InMemoryProgressRepository() })` — no network, no DB. Progress fixtures are derived, not literal: `weekStart` comes from `mondayOfToday()`. The accepted window is relative to today, so a hard-coded date turns the suite red a few months from now with a 400 that looks like a regression. Only T11's deliberately bad dates stay literal.

| # | Case | Asserts |
|---|---|---|
| T1 | `GET /health` | 200, `storage: "memory"` in tests; 503 with the degraded body when a fake repo's `ping` rejects |
| T2 | `GET /api/v1/plans` | 200, exactly 2 plans × 7 days; labels are exactly `Plan A: Rabu Tanpa Lari (Hujan)` and `Plan B: Rabu Jadi Lari (Cerah)` |
| T3 | **Catalog integrity** (pure test over `workoutProgram`) | sorted day ids equal the 14 literals in §4.1; every `weekday` present once per plan; every day id starts with its plan's prefix (`a-` in Plan A, `b-` in Plan B); **`days` with `kind: "run"` are exactly `a-sabtu`, `b-rabu`, `b-sabtu`**; every `id` ∈ `ExerciseId`; every `prescription` non-empty; `cue` is always a string (empty allowed); `amount` agrees with `prescription` — `unit === "seconds"` iff the cell contains `dtk`, and `sets` equals the leading `N` of `N ×`, is `6` for `"6 ronde"`, and is `null` only when the day has `rounds`; `amount === null` or `min ≤ max`; `perSide` true on exactly these six pairs — `a-selasa/reverselunge`, `b-senin/reverselunge`, `a-jumat/sideplank`, `b-selasa/sideplank`, `a-kamis/deadbug`, `b-jumat/deadbug` — and false on every other exercise that has an `amount` (`a-selasa/mountainclimbers` is the one `amount: null` row and has no `perSide`); `sets ≥ 1` unless `rounds !== null`; `restSeconds > 0`; `strength` ⇒ `exercises.length === 5 && footer !== null && summary === null`; `run`/`rest` ⇒ `exercises.length === 0 && summary !== null && footer === null`; `rounds !== null` only on `a-kamis` |
| T4 | GET progress, fresh device | `completedDayIds: []` |
| T5 | PUT `true` → GET | id contains `a-senin` |
| T6 | PUT `true` twice | still exactly one entry (in-memory path; the DB path is T16) |
| T7 | PUT `true` then `false` → GET | id absent |
| T8 | **Device isolation** | device B's GET is empty after device A writes |
| T9 | **Week isolation** | same `dayId`, different `weekStart` → independent |
| T10 | Missing / malformed `X-Device-Id` | 400 `INVALID_DEVICE_ID`, no write |
| T11 | `weekStart` values `2026-12-08` (a Tuesday), `2026-02-30` (rolls over to a Monday), `2026-13-01` (parses to Invalid Date), `mondayOfToday() − 63d` (before the window), and `mondayOfToday() + 21d` (after it) | 400 `INVALID_WEEK_START` for all five — not 500; both out-of-window cases are asserted on GET and PUT |
| T12 | `PUT /progress/a-foo` | 400 `UNKNOWN_DAY` |
| T13 | `PUT` with `completed: "yes"`, and a body of `{` (unparsable) | 400 `INVALID_BODY` in both cases — not 500 |
| T14 | `DELETE` for device A only | A's GET is empty afterwards; device B's *same* `weekStart` still returns its day ids |
| T15 | Unknown path | 404 in the standard error envelope |
| T16 | **Upsert against a real database** — skipped when `DATABASE_URL` is unset | `/health` returns 200 with `storage: "postgres"`; two identical PUTs leave exactly one row; `PUT true → GET` contains the id and `PUT false → GET` omits it while a direct `select` still shows the row; `DELETE` empties that device + week and leaves another device's rows |

No separate unit tests for the four use cases: they are one-line delegations, and T4–T14 already cover every branch through the route. `npm run typecheck` is the second gate.

**T16 writes and deletes real rows.** Run it against a Neon branch — `DATABASE_URL=<branch-url> npm test`. A shell variable wins over `.env` (`process.loadEnvFile` does not override existing values), so one command is enough.

---

## 11. Definition of done

- [ ] `npm test` green (T1–T16; T16 skips only when no `DATABASE_URL` is available), `npm run typecheck` clean.
- [ ] `npm run dev` → `curl localhost:3000/health` and `/api/v1/plans` return the shapes above.
- [ ] `PUT` + `GET` progress round-trips with `curl` and a device header.
- [ ] `vercel --prod` → `/health` reports `storage: "postgres"`.
- [ ] A cold Vercel restart keeps progress (proves the DB path, not the memory path).
- [ ] `plan/SPEC.md` matches the shipped response shapes — if implementation diverges, the spec is updated in the same commit.

---

## 12. Out of scope (named so nobody adds it)

- **OpenAPI/Swagger** — the contract here is ~60 lines; a generated spec would be a second thing to keep in sync. Add it when a third client appears.
- **CORS** — native KMP HTTP needs none. Add `cors()` the day `program-latihan.html` calls the API from a browser.
- **Rate limiting / abuse protection** — the API is unauthenticated by design; anyone with the URL can write. Acceptable for a single-user app with no sensitive data. If the URL leaks, add Vercel WAF rules rather than app code.
- **Storing which plan is active this week** — a UI toggle that the client already keeps locally. Server-side would need a second table for a value only the UI reads.
- **Auth tokens / `users` table** — `X-Device-Id` is an identifier, not a credential; it is spoofable. Deliberate: there is no private data to protect (§security note below).
- **Sync conflict resolution, `updatedAt` in responses, ETags** — one device per id (D6).
- **Logging/analytics, Sentry, metrics** — Vercel Runtime Logs cover v1.

**Security note for the record:** any client that knows a device id can read and write that device's checklist. This is a personal, single-user program with no PII beyond "which day you trained", so the trade is accepted. Do not put anything sensitive behind this API.
