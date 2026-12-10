# Sunaryx frontend

React, TypeScript and Vite serve a bilingual dashboard with English LTR and Persian RTL layouts. The demo defaults to English. The private dashboard defaults to Persian.

```sh
npm ci
npm run demo         # deterministic browser demo
npm run dev          # private API frontend
npm run build:demo   # static demo in dist/
npm run build        # private API frontend in dist/
npm run preview      # preview the last production build
npm test
npm run lint
npm run typecheck
```

The development API URL defaults to `http://localhost:5020`. Set `VITE_API_URL` in a local `.env.local` file to point private mode to another API. The standard production build uses the same origin when no API URL is set. Private request failures appear as errors or explicitly marked cached data.

The demo provides Sunny, Cloudy, Grid Outage and Night scenarios with fixed plant-local clocks. Set `?scenario=sunny|cloudy|grid-outage|night` to open a particular scenario. A URL without a scenario uses the current tab's remembered selection. Settings edits and alert acknowledgements remain in tab memory until reload. Demo bundles ignore `VITE_*` environment values and apply a Content Security Policy with `connect-src 'none'`.

Styles are under `src/styles/`. Translations live in `src/i18n/` and calendar and unit formatting in `src/lib/`. Query keys separate private data and each demo scenario. The production demo includes license and copyright notices in `dist/THIRD-PARTY-NOTICES.txt`.

## Browser acceptance

From the repository root, run `node tools/check-demo-artifact.mjs frontend/dist`. Leave `npm run preview` running in `frontend/`, then run the following command with the path to a directory containing a separately installed `playwright-core` and the path for test results. Local Chrome is required.

```sh
node tools/check-demo.mjs http://localhost:4173 /path/to/playwright-project /path/to/test-output
```
