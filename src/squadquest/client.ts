import { AxiError } from "axi-sdk-js";
import { baseUrl, readSession, resolveCredential, writeSession } from "../config.js";
import { resolveAnonKey } from "./keys.js";

/**
 * The only module that knows the backend is Supabase
 * (specs/architecture.md). Commands deal in domain objects; when v2 lands on
 * a different backend, a second adapter slots in behind this interface.
 */

export interface RequestOptions {
  /** Skip auth entirely — for the unauthenticated scrape-event function. */
  anonymous?: boolean;
  /** Ask PostgREST to return the affected rows. */
  representation?: boolean;
}

async function anonKey(): Promise<string> {
  const { key } = await resolveAnonKey(async (candidate) => {
    const response = await fetch(`${baseUrl()}/rest/v1/app_versions?select=*&limit=1`, {
      headers: { apikey: candidate, Authorization: `Bearer ${candidate}` },
    });
    return response.ok;
  });
  return key;
}

function token(): string | undefined {
  return resolveCredential()?.token;
}

/**
 * Exchange the refresh token for a new session. Returns the new access token,
 * or undefined when refresh isn't possible (no stored session, or an env
 * token we don't own the refresh side of).
 */
async function refreshSession(key: string): Promise<string | undefined> {
  const session = readSession();
  if (!session?.refresh_token) return undefined;

  const response = await fetch(`${baseUrl()}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: session.refresh_token }),
  });
  if (!response.ok) return undefined;

  const body = (await response.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_at?: number;
  };
  if (!body.access_token) return undefined;

  writeSession({
    ...session,
    access_token: body.access_token,
    refresh_token: body.refresh_token ?? session.refresh_token,
    expires_at: body.expires_at ?? session.expires_at,
  });
  return body.access_token;
}

interface RawError {
  message?: string;
  code?: string;
  details?: string;
  hint?: string;
  error?: { message?: string; code?: string } | string;
  error_description?: string;
  msg?: string;
}

/**
 * Translate a backend failure into something an agent can act on. Per AXI §6
 * the suggestion never names Supabase or PostgREST — it references our own
 * commands.
 */
function translate(status: number, body: RawError | undefined, what: string): AxiError {
  const nested = typeof body?.error === "object" ? body.error : undefined;
  const code = nested?.code ?? body?.code;
  const message =
    nested?.message ??
    body?.message ??
    body?.error_description ??
    body?.msg ??
    (typeof body?.error === "string" ? body.error : undefined) ??
    `request failed with status ${status}`;

  // Only the backend's own code means "no such event". A bare 404 from some
  // other endpoint (scrape-event returns one when no scraper matches) must
  // keep its real message — mapping every 404 here swallowed it and told the
  // caller to go list their events.
  if (code === "event-not-found") {
    return new AxiError(`no event found for that id`, "EVENT_NOT_FOUND", [
      "Run `squadquest-axi events` to list the events you can see",
    ]);
  }
  if (status === 403) {
    return new AxiError(message, "FORBIDDEN", [
      "Run `squadquest-axi auth status` to check who you are signed in as",
    ]);
  }
  if (status === 401) {
    return new AxiError("session expired — sign in again", "SESSION_EXPIRED", [
      "Run `squadquest-axi auth login --phone <number>` to sign in",
    ]);
  }
  return new AxiError(`${what}: ${message}`, code ?? "REQUEST_FAILED", [
    "Run `squadquest-axi doctor` to check credentials and connectivity",
  ]);
}

async function parseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text.length === 0) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return { message: text.slice(0, 200) };
  }
}

/**
 * One request, with a single refresh-and-retry on 401
 * (specs/behaviors/identity-and-session.md). `retrying` guards against
 * recursion: a 401 from the refresh path itself must not re-enter.
 */
async function send(
  path: string,
  init: RequestInit,
  what: string,
  options: RequestOptions,
  retrying = false,
): Promise<Response> {
  const key = await anonKey();
  const headers: Record<string, string> = {
    apikey: key,
    "Content-Type": "application/json",
    ...((init.headers as Record<string, string>) ?? {}),
  };

  if (!options.anonymous) {
    const bearer = token();
    if (!bearer) {
      throw new AxiError("not signed in", "NO_SESSION", [
        "Run `squadquest-axi auth login --phone <number>` to sign in",
      ]);
    }
    headers.Authorization = `Bearer ${bearer}`;
  } else {
    headers.Authorization = `Bearer ${key}`;
  }

  let response: Response;
  try {
    response = await fetch(`${baseUrl()}${path}`, { ...init, headers });
  } catch {
    throw new AxiError("could not reach SquadQuest", "UNREACHABLE", [
      "Check your network connection, then run `squadquest-axi doctor`",
    ]);
  }

  if (response.status === 401 && !options.anonymous && !retrying) {
    const refreshed = await refreshSession(key);
    if (refreshed) return send(path, init, what, options, true);
  }

  if (!response.ok) {
    throw translate(response.status, (await parseBody(response)) as RawError, what);
  }

  return response;
}

async function request(
  path: string,
  init: RequestInit,
  what: string,
  options: RequestOptions,
): Promise<unknown> {
  return parseBody(await send(path, init, what, options));
}

// PostgREST ─────────────────────────────────────────────────────────

export async function select<T>(query: string, what: string): Promise<T[]> {
  return ((await request(`/rest/v1/${query}`, { method: "GET" }, what, {})) ?? []) as T[];
}

/** Rows per request, and ids per `in.(...)` list (specs/api/conventions.md). */
const PAGE_ROWS = 1000;
const IDS_PER_REQUEST = 100;

/** One page plus the total number of matching rows, or an error without one. */
async function selectPage<T>(query: string, what: string): Promise<{ rows: T[]; total: number }> {
  const response = await send(
    `/rest/v1/${query}`,
    { method: "GET", headers: { Prefer: "count=exact" } },
    what,
    {},
  );
  const total = /\/(\d+)$/.exec(response.headers.get("content-range") ?? "")?.[1];
  const rows = await parseBody(response);
  if (total === undefined || !Array.isArray(rows)) {
    throw new AxiError(`${what}: the server did not say how many rows there are`, "UNEXPECTED_RESPONSE", [
      "Run `squadquest-axi doctor` to check credentials and connectivity",
    ]);
  }
  return { rows: rows as T[], total: Number(total) };
}

/**
 * Every matching row, or the first `max`. A server may cap a response below
 * what was asked for, and a capped page looks complete, so this keeps going
 * until it holds the total the server reports.
 *
 * `query` must have a filter or select, and an `order` ending in a unique key
 * whenever the result could span pages.
 */
export async function selectAll<T>(query: string, what: string, max = Infinity): Promise<T[]> {
  const all: T[] = [];
  while (all.length < max) {
    const size = Math.min(PAGE_ROWS, max - all.length);
    const { rows, total } = await selectPage<T>(`${query}&limit=${size}&offset=${all.length}`, what);
    all.push(...rows);
    if (rows.length === 0 || all.length >= total) break;
  }
  return all;
}

/**
 * Rows whose `column` is one of `ids`, in batches: ids travel in the query
 * string and the gateway refuses it past roughly 215 of them.
 */
export async function selectIn<T>(
  query: string,
  column: string,
  ids: string[],
  what: string,
): Promise<T[]> {
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += IDS_PER_REQUEST) batches.push(ids.slice(i, i + IDS_PER_REQUEST));
  const results = await Promise.all(
    batches.map((batch) =>
      selectAll<T>(`${query}&${column}=in.(${batch.join(",")})&order=id.asc`, what),
    ),
  );
  return results.flat();
}

/** How many rows match, without fetching them. */
export async function countRows(query: string, what: string): Promise<number> {
  return (await selectPage(`${query}&limit=1`, what)).total;
}

export async function insert<T>(
  table: string,
  body: unknown,
  what: string,
): Promise<T[]> {
  return ((await request(
    `/rest/v1/${table}`,
    { method: "POST", body: JSON.stringify(body), headers: { Prefer: "return=representation" } },
    what,
    {},
  )) ?? []) as T[];
}

export async function patch<T>(
  table: string,
  filter: string,
  body: unknown,
  what: string,
): Promise<T[]> {
  return ((await request(
    `/rest/v1/${table}?${filter}`,
    { method: "PATCH", body: JSON.stringify(body), headers: { Prefer: "return=representation" } },
    what,
    {},
  )) ?? []) as T[];
}

/** DELETE matching rows; returns the rows the server says it deleted. */
export async function remove<T>(table: string, filter: string, what: string): Promise<T[]> {
  return ((await request(
    `/rest/v1/${table}?${filter}`,
    { method: "DELETE", headers: { Prefer: "return=representation" } },
    what,
    {},
  )) ?? []) as T[];
}

// Edge functions ────────────────────────────────────────────────────

/**
 * Client-callable edge functions only. The `set-event-*` / `update-event-*`
 * functions are database webhooks and must never be called from here
 * (specs/api/conventions.md).
 */
export async function callFunction<T>(
  name: string,
  body: unknown,
  what: string,
  options: RequestOptions = {},
): Promise<T> {
  return (await request(
    `/functions/v1/${name}`,
    { method: "POST", body: JSON.stringify(body) },
    what,
    options,
  )) as T;
}

export async function getFunction<T>(
  name: string,
  query: string,
  what: string,
  options: RequestOptions = {},
): Promise<T> {
  return (await request(
    `/functions/v1/${name}?${query}`,
    { method: "GET" },
    what,
    options,
  )) as T;
}

/** Unauthenticated connectivity probe used by `doctor`. */
export async function reachable(): Promise<boolean> {
  try {
    const response = await fetch(`${baseUrl()}/rest/v1/`, { method: "HEAD" });
    return response.status < 500;
  } catch {
    return false;
  }
}
