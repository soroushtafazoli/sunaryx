# Sunaryx backend

ASP.NET Core (.NET 10) API for the Sunaryx solar monitor. Use it on localhost or a restricted private network. The public browser demo is built and served separately. [Private API limitations](../docs/private-mode-limitations.md)

```
src/
  Sunaryx.Domain          plant, battery, tariff, power frames, energy days/months/years, devices, alarms, outage detector, sun times
  Sunaryx.Application     ports (data source, storage, notifier), use cases, ingest service, settings, polling policy, options
  Sunaryx.Infrastructure  data sources (Simulator, Solarman cloud) · PostgreSQL/TimescaleDB storage + migrations · ingest worker
  Sunaryx.Api             minimal API under /api/v1, SignalR hub /hubs/live, OpenAPI + Swagger UI, health
tests/
  Sunaryx.UnitTests         domain, application (ingest with in-memory store), simulator, Solarman — no database
  Sunaryx.IntegrationTests  real PostgreSQL + TimescaleDB: storage, REST API end to end, SignalR hub, background worker
```

## Run

The API needs the database (migrations run on start, `Sunaryx:Database:MigrateOnStart`):

```bash
cp .env.example .env          # set POSTGRES_PASSWORD
docker compose up -d db       # TimescaleDB on 127.0.0.1:5432
dotnet user-secrets --project backend/src/Sunaryx.Api set "ConnectionStrings:Sunaryx" "Host=localhost;Database=sunaryx;Username=sunaryx;Password=..."
dotnet run --project backend/src/Sunaryx.Api --launch-profile http   # http://localhost:5020
```

On the **Simulator** (default) the worker backfills 400 days of daily energy and a week of frames on the first start, then polls
(5 min in daylight, 15 min at night). API docs: <http://localhost:5020/swagger> (Development, or `Sunaryx:Api:ExposeDocs=true`),
raw spec `/openapi/v1.json`; ready-made requests in `src/Sunaryx.Api/Sunaryx.Api.http`.

| Endpoint | What |
|---|---|
| `GET /api/v1/live` | latest stored snapshot: power, today's counters, backup estimate, income |
| `GET /api/v1/frames?date=` | one day's power curve (default today) + data gaps |
| `GET /api/v1/readings/{metric}?date=` | grid voltage / frequency, battery / inverter temperature |
| `GET /api/v1/energy/days?from=&to=` · `/months?year=` · `/years` | aggregates; missing days are `missing: true`, never zero |
| `GET /api/v1/outages?from=&to=` · `/outages/{id}` | outage log (derived from polls) with typical load; one outage with its load profile |
| `GET /api/v1/devices` · `GET /alarms` · `POST /alarms/{id}/acknowledge` | devices, alarms, acknowledgement |
| `GET/PUT /api/v1/settings` | tariff, reserve %, outage load / schedule, theme, Telegram alerts |
| `GET /health` | liveness + database |
| SignalR `/hubs/live` | event `snapshot` (same JSON as `/live`) on connect and for each new snapshot |

Any client that can reach the API can read telemetry, change settings and acknowledge alarms. Restrict HTTP and SignalR access at the network boundary.

## Tests

```bash
dotnet test backend/Sunaryx.slnx
```

The integration tests create a throw-away `sunaryx_it_*` database next to the dev one (they never touch `sunaryx` itself), using
`SUNARYX_TEST_CONNECTION` or the API's `ConnectionStrings:Sunaryx` user-secret. Without a reachable server they are **skipped**;
set `SUNARYX_REQUIRE_DB=1` (CI) to make that a failure.

## Database migrations

EF Core migrations live in `src/Sunaryx.Infrastructure/Storage/Migrations`. The hypertable / compression SQL is hand-added to `InitialCreate`.

```bash
dotnet ef migrations add <Name> --project backend/src/Sunaryx.Infrastructure --startup-project backend/src/Sunaryx.Api --output-dir Storage/Migrations
```

## Configuration

Everything lives under `Sunaryx:*` in `appsettings.json` (plant, backup, simulator, polling). Secrets never go there —
use user-secrets (the API project has a `UserSecretsId`):

```bash
dotnet user-secrets --project backend/src/Sunaryx.Api set "ConnectionStrings:Sunaryx" "Host=localhost;Database=sunaryx;Username=sunaryx;Password=..."
```

### Real plant (Solarman cloud)

```bash
dotnet user-secrets --project backend/src/Sunaryx.Api set "Sunaryx:Solarman:AppId" "..."
dotnet user-secrets --project backend/src/Sunaryx.Api set "Sunaryx:Solarman:AppSecret" "..."
dotnet user-secrets --project backend/src/Sunaryx.Api set "Sunaryx:Solarman:Email" "..."
dotnet user-secrets --project backend/src/Sunaryx.Api set "Sunaryx:Solarman:PasswordSha256" "<sha256 of the password, lower-case hex>"
dotnet user-secrets --project backend/src/Sunaryx.Api set "Sunaryx:DataSource:Kind" "SolarmanCloud"
```

Missing credentials stop the app at start-up with a message naming the settings. Optional: `Sunaryx:Solarman:StationId` /
`InverterSn` to pin a station or inverter (default: the account's first). The client keeps the token (~60 days) in
memory, retries network/5xx/429 with back-off (`MaxRetries`, `RetryBaseDelaySeconds`), and stays under
`Sunaryx:Polling:MaxCallsPerMinute` and `YearlyQuota`. Calls per use: live 2, frames 1, daily 1 per 30 days, monthly 1,
devices 1 + 1 per device, alarms 1 per 50.

Useful switches: Ingest worker: `Sunaryx:Ingest:*` (`Enabled`, backfill sizes, sync intervals). `Sunaryx:Plant:Profile` = `ExportSale` | `SelfConsumption`; `Sunaryx:Simulator:Mode` = `Varied` |
`ReferenceDay` (the same synthetic day each day); `Sunaryx:Simulator:Seed`.
