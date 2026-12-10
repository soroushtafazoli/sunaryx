/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** API base URL; empty = same origin. Defaults to http://localhost:5020 in development. */
  readonly VITE_API_URL?: string;
  /** "true" → demo data for every endpoint, no backend needed. */
  readonly VITE_USE_MOCKS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
