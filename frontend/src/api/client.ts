import { USE_MOCKS } from './mode';
import type { ProblemDetails } from './types';

/** A non-2xx response (or a network failure, status 0) from the Sunaryx API. */
export class ApiError extends Error {
  readonly status: number;
  readonly problem: ProblemDetails | null;

  constructor(status: number, message: string, problem: ProblemDetails | null = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.problem = problem;
  }
}

/**
 * Base URL of the API. In development it defaults to the API's launch profile (port 5020, CORS already allows
 * http://localhost:5173); in production the API is served from the same origin unless VITE_API_URL says otherwise.
 */
export function apiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_URL as string | undefined;
  if (configured !== undefined && configured !== '') return configured.replace(/\/+$/, '');
  return import.meta.env.DEV ? 'http://localhost:5020' : '';
}

export function buildUrl(path: string, query?: Record<string, string | number | undefined>): string {
  const url = `${apiBaseUrl()}/api/v1${path.startsWith('/') ? path : `/${path}`}`;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined) params.set(k, String(v));
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

async function parseProblem(res: Response): Promise<ProblemDetails | null> {
  try {
    return (await res.json()) as ProblemDetails;
  } catch {
    return null;
  }
}

export async function apiRequest<T>(
  method: 'GET' | 'PUT' | 'POST',
  path: string,
  options: { query?: Record<string, string | number | undefined>; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  if (import.meta.env.MODE === 'demo' || USE_MOCKS)
    throw new ApiError(0, 'Private API requests are disabled in demo mode');
  let res: Response;
  try {
    res = await fetch(buildUrl(path, options.query), {
      method,
      signal: options.signal,
      headers: {
        Accept: 'application/json',
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new ApiError(0, 'Network error: the API is not reachable');
  }
  if (!res.ok) {
    const problem = await parseProblem(res);
    throw new ApiError(res.status, problem?.detail ?? problem?.title ?? res.statusText, problem);
  }
  if (res.status === 204) return undefined as T; // e.g. acknowledging an alarm
  return (await res.json()) as T;
}

export const apiGet = <T>(
  path: string,
  query?: Record<string, string | number | undefined>,
  signal?: AbortSignal,
) => apiRequest<T>('GET', path, { query, signal });
