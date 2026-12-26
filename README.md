# FEN MVP

FEN is an Expo Router app for local one-off jobs. Workers can browse jobs, apply, message selected posters, and view route/profitability recommendations backed by the separate `route-ai-agent` API.

## Source review and project home

The existing [FEN GitHub repository](https://github.com/gitjim32123/fen-mvp) hosts the app and a routing source snapshot on separate branches. The [current app draft review](https://github.com/gitjim32123/fen-mvp/pull/1) contains the app candidate. The [routing source review](https://github.com/gitjim32123/fen-mvp/tree/routing/source-review-20261226) contains the existing tested Python code without downloaded feeds or generated graphs. The original routing history remains in the local repository and verified recovery bundle: historical binaries exceed GitHub's normal file limit, so the published routing branch is an independent source snapshot with a provenance note. These are two local repositories, not two user-facing services. Do not merge the unrelated routing branch into the app branch or replace either checkout. No new GitHub repository or replacement application is required.

Source publication is not deployment. The draft candidate remains subject to final safety/support operations, privacy/legal decisions, real final-URL authentication checks, routing readiness and full browser/device acceptance. Keep the established branding, free membership and direct payment model. Apply approved database changes and deploy only the specifically verified release with backup and rollback evidence.

## Stack

- Expo SDK 54 with Expo Router
- React Native / React Native Web
- Supabase Auth, Postgres, Realtime-compatible tables, and Storage
- route-ai-agent for route quotes, profitability, and job matching

## Setup

Install dependencies:

```sh
npm install
```

Create a local `.env` from `.env.example` and fill in the project-specific public Supabase values:

```sh
EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-public-anon-key
EXPO_PUBLIC_ROUTE_AI_AGENT_BASE_URL=http://localhost:8000
EXPO_PUBLIC_ENABLE_ROUTE_QUOTES=true
EXPO_PUBLIC_ENABLE_PROFITABILITY=true
EXPO_PUBLIC_ENABLE_JOB_MATCHING=true
EXPO_PUBLIC_PROFITABILITY_TASK_DURATION_MINUTES=60
EXPO_PUBLIC_JOB_MATCHING_TASK_DURATION_MINUTES=60
```

`.env` is intentionally ignored. Do not commit local secrets or production-only configuration.

## Run

```sh
npm run web
```

Other Expo targets:

```sh
npm run android
npm run ios
npm start
```

## Beta deployment

The web beta uses the existing EAS Hosting project configured in `app.json`.
Its stable URL is `https://fen--beta.expo.app`, and the preview environment
points route requests at `https://141-147-109-169.sslip.io`.

Keep Supabase, route feature flags, task durations, and map settings in the EAS
`preview` environment. Before uploading, export a fresh static build with those
preview values available to Expo, then deploy that exact output:

```sh
npx expo export --platform web --clear
eas deploy --export-dir dist --environment preview
```

Do not run `eas deploy` against an existing `dist` directory without rebuilding
it: EAS Hosting can upload that older export, including stale embedded public
environment values.

The route API must include `https://fen--beta.expo.app` in
`CORS_ALLOW_ORIGINS`. Verify the browser preflight after every hostname or alias
change; direct `/health` success does not prove browser access.

## Route AI Integration

The app talks to `route-ai-agent` through `EXPO_PUBLIC_ROUTE_AI_AGENT_BASE_URL`.

For local web development, start both routing processes from the sibling
`route-ai-agent` checkout before Expo. Activate that repository's Python 3.12
environment first so its API start script does not fall back to another system
Python:

```powershell
cd ..\route-ai-agent
.\.venv\Scripts\Activate.ps1
.\scripts\start-otp.ps1
.\scripts\start-api.ps1
```

The API health check alone does not prove route calculation is available: OTP
must also be listening on the configured OTP URL (normally `127.0.0.1:8080`).

Current FEN UI surfaces only:

- Walk
- Bicycle
- Car
- Bus
- Train

Train uses the backend's regional scheduled rail graph. The separate combined
public transport API mode is not an additional UI row. See the sibling backend's
`docs/current-free-transit.md` for coverage, startup and fare limitations.

Route quotes and profitability are shown on job detail when enabled. Job matching is shown on the worker browse list when enabled. Matching uses provisional timing for jobs without an agreed start time:

- `Need now`: current time rounded up to the next 15 minutes
- `Flexible`: a sensible future default from the app timing helper
- Confirmed jobs: the agreed start time

Provisional results are labelled as estimated until a start time is agreed.

Bus/public-transport results depend on the local `route-ai-agent` OpenTripPlanner graph having current GTFS timetable data. If GTFS is missing or outside its service period, OTP may return `OUTSIDE_SERVICE_PERIOD`; FEN treats that as an unavailable bus mode, keeps walk/bicycle/car results eligible, and does not show raw OTP text to normal users.

## Supabase

Schema and RLS artifacts live in `supabase/`.

Do not apply migrations directly to production without review. The current artifact set documents:

- active tables
- indexes
- RLS policies
- `job-photos` Storage bucket
- worker completion helper RPC
- reopened-job application reset helper RPC

`profiles.strike_count` is not part of the active app schema.

## Tests And Checks

```sh
npm run typecheck
npm run test:route-quotes
npm run test:profitability
npm run test:job-matching
npm test
npx --no-install expo config --type public
npx --no-install expo-doctor
```

`expo-doctor` may require working local TLS trust for checks that call Expo or React Native Directory services.

## Known Limitations

- No separate combined public-transport UI; bus and train are compared separately.
- No automatic accept/apply decisions are made inside FEN.
- FEN does not calculate route costs, profitability, or matching scores locally.
- Job photo upload requires the `job-photos` bucket, `job_photos` table, and policies to be deployed.
- Worker completion and reopened-application reset require the lifecycle helper RPC migration to be deployed.
- Production route-ai-agent URLs must be configured per environment; `localhost:8000` is local development only.
