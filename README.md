# Sunaryx

**[Open the live Sunaryx demo](https://sunaryx.st-dev.click)** · Runs in your browser with synthetic data.

Sunaryx is a bilingual dashboard for a rooftop solar plant with battery backup. Follow the flow of power between the panels, battery, home and grid, then review how much energy the plant exported or how the battery held up during an outage. The interface supports Persian with a Jalali calendar and English.

The React and TypeScript frontend is built with Vite. Its four dashboard pages are Live, History, Battery & Backup, and Devices & Alerts. The static demo uses a browser-only simulator. In private mode the same UI reads an ASP.NET Core 10 API backed by PostgreSQL and TimescaleDB. The API ingests data from a server-side simulator or a Solarman Cloud adapter and publishes snapshots over SignalR.

![Sunaryx Live dashboard showing the synthetic Sunny scenario](docs/screenshots/live-sunny.png)

[History in dark mode](docs/screenshots/history-dark.png) · [Persian History on mobile](docs/screenshots/history-persian.png)

## Highlights

- Live power flow and daily replay with solar, battery and grid readings.
- Historical trends, interactive chart inspection, a production calendar and CSV exports.
- Battery backup estimates and device and alert views.

## Try the demo

Install Node.js 22.12 or later in the 22.x line, then run these commands from the project root.

```sh
cd frontend
npm ci
npm run demo
```

Open [the dashboard](http://localhost:5173). A new demo session opens in English on a sunny day. The selector switches between `sunny`, `cloudy`, `grid-outage`, and `night`. Open a specific view with `?scenario=grid-outage&lang=en` on any route. All four dashboard pages share the selected clock and synthetic plant. The scenarios, readings and device identities in the demo are simulated.

Use `npm run build:demo` from `frontend/` to build `frontend/dist/`, including the MIT license and bundled third-party notices. Run `npm run preview` to serve that production output locally. The demo build excludes client environment variables and uses a Content Security Policy that blocks network connections from the application.

New demo tabs start in Phoenix with USD. Choose `site=phoenix`, `site=reunion` or `site=isfahan` to simulate the same rooftop system in a different location. Each scenario uses the local clock. The outage begins about half an hour before local sunset. For example, open [the Isfahan outage with English labels and USD](http://localhost:5173/?site=isfahan&currency=USD&scenario=grid-outage&lang=en).

Changing the site selects its default currency. Override it with `currency=USD`, `currency=EUR` or `currency=IRT`. Each currency uses a sample export tariff. Edit it under Settings → Electricity sales. The demo does no currency conversion. The tab remembers the scenario, site, currency and tariff per site and currency. URL selections take precedence. Switching site or currency reloads the demo, resetting other calculation settings and alert acknowledgements. Language and theme persist in browser preferences. Demo CSVs carry the source and scenario in the filename and data columns.

For deployment, serve the contents of `frontend/dist/` at the root of a dedicated HTTPS origin. Return `index.html` for dashboard routes and return 404 for missing assets and API or hub paths. Revalidate HTML and cache hashed files under `/assets/` as immutable. Keep the demo origin separate from the API, SignalR and database. Preserve the Content Security Policy and add an HTTP `frame-ancestors` restriction on the static host.

## Run with the API

Install the .NET SDK specified by `backend/global.json` and start PostgreSQL with TimescaleDB. Follow the backend setup, then run `npm ci` and `npm run dev` from `frontend/`. It connects to `http://localhost:5020` by default. `npm run build` builds the private API frontend.

Solarman mode requires an authorized Solarman OpenAPI account, app ID, app secret, account email and SHA-256 password digest. Set these through local user-secrets or private environment configuration. A station ID or inverter serial can be configured locally if account discovery needs to be constrained.

Keep the API and SignalR on localhost or a restricted private network. The API currently lacks application authentication and authorization. Solarman can report incomplete counters, and outage and backup estimates depend on available telemetry and hardware limits. [Backend setup](backend/README.md) · [Private mode limitations](docs/private-mode-limitations.md)

## Verify

Run `npm test`, `npm run lint`, `npm run typecheck`, and `npm run build:demo` in `frontend/`. From the repository root, run `node tools/check-demo-artifact.mjs frontend/dist` to check the built demo and `dotnet test backend/tests/Sunaryx.UnitTests` to run the backend unit tests.

The backend integration suite uses a disposable database on a configured TimescaleDB server. Set `SUNARYX_TEST_CONNECTION` and `SUNARYX_REQUIRE_DB=1` before running `dotnet test backend/tests/Sunaryx.IntegrationTests`. The browser acceptance script requires local Chrome and a local install of `playwright-core`. See the frontend guide for the command. [Frontend guide](frontend/README.md)

## License

Sunaryx is distributed under the MIT license. The production static demo includes the license texts for its bundled dependencies and fonts. [MIT license](LICENSE) · [Third-party notices for the demo](THIRD-PARTY-NOTICES.txt)
