/** @format */

import { OpenEMRError } from "./errors.js";
import type {
 AccessTokenProvider,
 FhirBundle,
 FhirResource,
 OpenEMRClientSettings,
 OpenEMRCreateResult,
 QueryValue,
} from "./types.js";

export * from "./types.js";

export function createdResourceId(result: unknown): string | undefined {
 if (!result || typeof result !== "object") return undefined;
 const { uuid, id } = result as OpenEMRCreateResult;
 if (typeof uuid === "string" && uuid) return uuid;
 if (typeof id === "string" && id) return id;
 if (typeof id === "number") return String(id);
 return undefined;
}

interface RequestOptions {
 method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
 query?: Record<string, QueryValue | QueryValue[]>;
 body?: unknown;
 accept?: string;
}

function buildQuery(query?: RequestOptions["query"]): string {
 if (!query) return "";
 const params = new URLSearchParams();
 for (const [key, raw] of Object.entries(query)) {
  if (raw === undefined || raw === null || raw === "") continue;
  const values = Array.isArray(raw) ? raw.filter((v) => v != null) : [raw];
  for (const v of values) params.append(key, String(v));
 }
 const s = params.toString();
 return s ? `?${s}` : "";
}

function normalizePath(path: string): string {
 return path.startsWith("/") ? path : `/${path}`;
}

const TOKEN_EXPIRY_SKEW_MS = 60_000;

function decodeJwtPayload(token: string): Record<string, unknown> | null {
 const encoded = token.split(".")[1];
 if (!encoded) return null;
 try {
  const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  if (typeof atob !== "function") return null;
  const payload: unknown = JSON.parse(atob(padded));
  return payload && typeof payload === "object"
   ? (payload as Record<string, unknown>)
   : null;
 } catch {
  return null;
 }
}

function isTokenUsable(token: string | null): token is string {
 if (!token) return false;
 const exp = decodeJwtPayload(token)?.exp;
 if (typeof exp !== "number") return true;
 return exp * 1000 > Date.now() + TOKEN_EXPIRY_SKEW_MS;
}

class OpenEMRClient {
 private readonly apiBase: string;
 private readonly fhirBase: string;
 private readonly tokenProvider: AccessTokenProvider;
 private readonly fetchImpl: typeof fetch;

 private cachedToken: string | null = null;
 private tokenPromise: Promise<string> | null = null;

 constructor(settings: OpenEMRClientSettings) {
  const fetchImpl = settings.fetch ?? globalThis.fetch;
  if (!fetchImpl) {
   throw new OpenEMRError(
    "OpenEMRClient requires a fetch implementation in this runtime",
   );
  }

  this.apiBase = settings.baseUrl.replace(/\/+$/, "");
  this.fhirBase = `${this.apiBase}/fhir`;
  this.tokenProvider = settings.tokenProvider;
  this.fetchImpl =
   settings.fetch ?? fetchImpl.bind(globalThis);
 }

 private async getAccessToken(force = false): Promise<string> {
  if (force) {
   this.cachedToken = null;
  } else if (isTokenUsable(this.cachedToken)) {
   return this.cachedToken;
  }

  if (!force && this.tokenPromise) {
   return this.tokenPromise;
  }

  const pending = Promise.resolve(this.tokenProvider(force))
   .then((token) => {
    this.cachedToken = token;
    return token;
   })
   .catch((e) => {
    this.cachedToken = null;
    throw e;
   });

  this.tokenPromise = pending;
  try {
   return await pending;
  } finally {
   if (this.tokenPromise === pending) this.tokenPromise = null;
  }
 }

 private async request<T>(
  base: string,
  path: string,
  {
   method = "GET",
   query,
   body,
   accept = "application/json",
  }: RequestOptions = {},
 ): Promise<T> {
  const url = `${base}${normalizePath(path)}${buildQuery(query)}`;
  const headers: Record<string, string> = { Accept: accept };

  let payload: string | undefined;
  if (body !== undefined) {
   headers["Content-Type"] = "application/json";
   payload = JSON.stringify(body);
  }

  const send = async (token: string): Promise<Response> => {
   headers.Authorization = `Bearer ${token}`;
   try {
    return await this.fetchImpl(url, { method, headers, body: payload });
   } catch (e) {
    throw new OpenEMRError(
     `Upstream OpenEMR unreachable: ${(e as Error).message}`,
     {
      status: 502,
      code: "OPENEMR_UNREACHABLE",
      cause: e,
     },
    );
   }
  };

  let response = await send(await this.getAccessToken());
  if (response.status === 401) {
   response = await send(await this.getAccessToken(true));
  }

  const text = await response.text();
  const json = text ? safeParse(text) : null;

  if (!response.ok) {
   const detail =
    (json &&
     ((json as { issue?: unknown }).issue ??
      (json as { error_description?: unknown }).error_description)) ||
    response.statusText;
   throw new OpenEMRError(
    typeof detail === "string"
     ? detail
     : `OpenEMR request failed with ${response.status}`,
    {
     status: response.status,
     code: "OPENEMR_API_ERROR",
     body: json,
    },
   );
  }

  return json as T;
 }

 // FHIR R4: /apis/default/fhir
 public readonly fhir = {
  get: <T = unknown>(path: string): Promise<T> =>
   this.request<T>(this.fhirBase, path),

  post: <T = unknown>(
   path: string,
   body: Record<string, unknown>,
  ): Promise<T> =>
   this.request<T>(this.fhirBase, path, { method: "POST", body }),

  read: <R extends FhirResource = FhirResource>(
   resourceType: string,
   id: string,
  ): Promise<R> => this.request<R>(this.fhirBase, `/${resourceType}/${id}`),

  search: (
   resourceType: string,
   params: Record<string, QueryValue | QueryValue[]>,
  ): Promise<FhirBundle> =>
   this.request<FhirBundle>(this.fhirBase, `/${resourceType}`, {
    query: params,
   }),

  create: <R = FhirResource>(
   resourceType: string,
   resource: Record<string, unknown>,
  ): Promise<R> =>
   this.request<R>(this.fhirBase, `/${resourceType}`, {
    method: "POST",
    body: resource,
   }),

  update: <R extends FhirResource = FhirResource>(
   resourceType: string,
   id: string,
   resource: Record<string, unknown>,
  ): Promise<R> =>
   this.request<R>(this.fhirBase, `/${resourceType}/${id}`, {
    method: "PUT",
    body: { ...resource, id },
   }),
 };

 // Standard REST: /apis/default
 public readonly standard = {
  get: async <T = Record<string, unknown>>(
   path: string,
   params?: Record<string, QueryValue>,
  ): Promise<T[]> => {
   const envelope = await this.request<unknown>(this.apiBase, path, {
    query: params,
   });
   return unwrapOrThrow<T>(envelope);
  },

  post: async <T = Record<string, unknown>>(
   path: string,
   body: Record<string, unknown>,
  ): Promise<T[]> => {
   const envelope = await this.request<unknown>(this.apiBase, path, {
    method: "POST",
    body,
   });
   return unwrapOrThrow<T>(envelope);
  },

  put: async <T = Record<string, unknown>>(
   path: string,
   body: Record<string, unknown>,
  ): Promise<T[]> => {
   const envelope = await this.request<unknown>(this.apiBase, path, {
    method: "PUT",
    body,
   });
   return unwrapOrThrow<T>(envelope);
  },

  delete: async <T = Record<string, unknown>>(
   path: string,
   params?: Record<string, QueryValue>,
  ): Promise<T[]> => {
   const envelope = await this.request<unknown>(this.apiBase, path, {
    method: "DELETE",
    query: params,
   });
   return unwrapOrThrow<T>(envelope);
  },
 };
}

function unwrapOrThrow<T>(envelope: unknown): T[] {
 if (envelope === null || envelope === undefined) return [];
 if (Array.isArray(envelope)) return envelope as T[];
 if (typeof envelope !== "object") return [];

 const record = envelope as Record<string, unknown>;
 const hasValidationFields =
  "validationErrors" in record || "internalErrors" in record;

 if (hasValidationFields) {
  throwIfMessages(
   [
    ...collectMessages(record.validationErrors),
    ...collectMessages(record.internalErrors),
   ],
   envelope,
  );
 } else if (!("data" in record || "id" in record)) {
  const fields = Object.values(record);
  const hasMetadata = Object.keys(record).some((key) =>
   METADATA_KEYS.has(key),
  );
  if (
   !hasMetadata &&
   fields.length > 0 &&
   fields.every((v) => v && typeof v === "object" && !Array.isArray(v)) &&
   fields.every(hasOnlyStringLeaves)
  ) {
   throwIfMessages(collectMessages(fields), envelope);
  }
 }

 if ("data" in record) {
  if (Array.isArray(record.data)) return record.data as T[];
  if (record.data !== undefined && record.data !== null) {
   return [record.data as T];
  }
 }

 return [envelope as T];
}

function safeParse(text: string): unknown {
 try {
  return JSON.parse(text);
 } catch {
  return text;
 }
}

const METADATA_KEYS = new Set([
 "meta",
 "links",
 "link",
 "resourceType",
 "entry",
 "total",
]);

function hasOnlyStringLeaves(value: unknown): boolean {
 if (typeof value === "string") return true;
 if (Array.isArray(value)) return value.every(hasOnlyStringLeaves);
 if (value && typeof value === "object") {
  return Object.values(value).every(hasOnlyStringLeaves);
 }
 return false;
}

function collectMessages(value: unknown, out: string[] = []): string[] {
 if (typeof value === "string") {
  out.push(value);
 } else if (Array.isArray(value)) {
  for (const v of value) collectMessages(v, out);
 } else if (value && typeof value === "object") {
  for (const v of Object.values(value)) collectMessages(v, out);
 }
 return out;
}

function throwIfMessages(messages: string[], envelope: unknown): void {
 if (messages.length === 0) return;
 throw new OpenEMRError(messages.join("; "), {
  status: 400,
  code: "OPENEMR_API_ERROR",
  body: envelope,
 });
}

export default OpenEMRClient;
