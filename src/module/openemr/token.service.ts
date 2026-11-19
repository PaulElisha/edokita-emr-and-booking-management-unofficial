/** @format */

import { OpenEMR } from "@/env.ts";
import {
 signOpenEMRAssertion,
 signOpenEMRClientAssertion,
} from "@auth/jwt.ts";
import {
 CLIENT_ASSERTION_TYPE,
 SERVICE_ACCOUNT_GRANT,
 SERVICE_ACCOUNT_PASSWORD_SCOPE,
 SERVICE_ACCOUNT_SCOPE,
} from "@openemr-config/service-account.config.ts";
import { roleScope } from "@openemr-config/user.config.ts";
import { findUserById } from "@module/user/helper.ts";
import APIError from "@shared/error/APIError.ts";
import { toError } from "@shared/error/error.ts";
import type { Result } from "@shared/types.ts";
import type { HttpStatusCodeType } from "@enum/http.ts";
import type { UserRole } from "@db/schema/role.ts";
import { findTokens, getTokens, saveTokens } from "./token.store.ts";

const TOKEN_EXPIRY_SKEW_MS = 60_000;

interface TokenEndpointResponse {
 access_token?: string;
 expires_in?: number;
 scope?: string;
 error?: string;
 error_description?: string;
}

interface CachedServiceToken {
 token: string;
 expiresAt: number;
}

const serviceTokens = new Map<string, CachedServiceToken>();
const serviceRequests = new Map<string, Promise<string>>();
const exchangesInFlight = new Map<string, Promise<Result<string>>>();

async function parseTokenResponse(
 response: Response,
): Promise<TokenEndpointResponse> {
 const text = await response.text();
 let json: TokenEndpointResponse | null = null;
 try {
  json = text ? (JSON.parse(text) as TokenEndpointResponse) : null;
 } catch {
  json = null;
 }

 if (!response.ok) {
  const detail =
   json?.error_description ??
   json?.error ??
   (text || response.statusText || "Unknown error");
  throw APIError.openEmr(
   `OpenEMR token request failed: ${detail}`,
   response.status as HttpStatusCodeType,
  );
 }

 if (!json?.access_token) {
  throw APIError.openEmr("OpenEMR did not return an access token");
 }

 return json;
}

async function postTokenEndpoint(
 site: string,
 body: URLSearchParams,
): Promise<TokenEndpointResponse> {
 const response = await fetch(OpenEMR.tokenUrl(site), {
  method: "POST",
  headers: {
   Accept: "application/json",
   "Content-Type": "application/x-www-form-urlencoded",
  },
  body: body.toString(),
 });
 return parseTokenResponse(response);
}

async function requestClientCredentialsToken(
 site: string,
): Promise<TokenEndpointResponse> {
 const tokenUrl = OpenEMR.tokenUrl(site);
 const assertion = await signOpenEMRClientAssertion(tokenUrl);

 return postTokenEndpoint(
  site,
  new URLSearchParams({
   grant_type: SERVICE_ACCOUNT_GRANT,
   client_id: OpenEMR.clientId,
   client_assertion_type: CLIENT_ASSERTION_TYPE,
   client_assertion: assertion,
   scope: SERVICE_ACCOUNT_SCOPE,
  }),
 );
}

async function requestPasswordGrantToken(
 site: string,
): Promise<TokenEndpointResponse> {
 if (!OpenEMR.clientSecret) {
  throw APIError.internalServer(
   "OPENEMR_CLIENT_SECRET is not configured; cannot mint an OpenEMR service token",
  );
 }

 return postTokenEndpoint(
  site,
  new URLSearchParams({
   grant_type: "password",
   client_id: OpenEMR.clientId,
   client_secret: OpenEMR.clientSecret,
   username: OpenEMR.username,
   password: OpenEMR.password,
   user_role: "users",
   scope: SERVICE_ACCOUNT_PASSWORD_SCOPE,
  }),
 );
}

async function requestServiceAccountToken(site: string): Promise<string> {
 const data =
  OpenEMR.username && OpenEMR.password
   ? await requestPasswordGrantToken(site)
   : await requestClientCredentialsToken(site);

 serviceTokens.set(site, {
  token: data.access_token as string,
  expiresAt:
   Date.now() + (data.expires_in ?? 3600) * 1000 - TOKEN_EXPIRY_SKEW_MS,
 });
 return data.access_token as string;
}

export function getServiceAccountToken(
 site: string = OpenEMR.defaultSite,
 force = false,
): Promise<string> {
 const cached = serviceTokens.get(site);
 if (!force && cached && cached.expiresAt > Date.now()) {
  return Promise.resolve(cached.token);
 }

 const inflight = serviceRequests.get(site);
 if (!force && inflight) return inflight;

 const promise = requestServiceAccountToken(site)
  .catch((e) => {
   serviceTokens.delete(site);
   throw e;
  })
  .finally(() => {
   serviceRequests.delete(site);
  });

 serviceRequests.set(site, promise);
 return promise;
}

async function exchangeUserToken(
 userId: string,
 email: string,
 role: UserRole,
 site: string,
): Promise<Result<string>> {
 try {
  const scope = roleScope(role);
  const assertion = await signOpenEMRAssertion({ userId, email, role, site });

  let serviceToken: string;
  try {
   serviceToken = await getServiceAccountToken(site);
  } catch (e) {
   return [null, toError(e)];
  }

  const response = await fetch(
   `${OpenEMR.apiBaseForSite(site)}/api/oidc-broker/token-exchange`,
   {
    method: "POST",
    headers: {
     Accept: "application/json",
     Authorization: `Bearer ${serviceToken}`,
     "Content-Type": "application/json",
    },
    body: JSON.stringify({
     subject_token: assertion,
     client_id: OpenEMR.clientId,
     role,
     site,
     scope,
    }),
   },
  );

  const data = await parseTokenResponse(response);
  const accessToken = data.access_token as string;
  const expiresAt = new Date(
   Date.now() + (data.expires_in ?? 3600) * 1000 - TOKEN_EXPIRY_SKEW_MS,
  );

  const [, saveErr] = await saveTokens(userId, {
   accessToken,
   expiresAt,
   scope: data.scope ?? scope,
   site,
  });
  if (saveErr) return [null, saveErr];

  return [accessToken, null];
 } catch (e) {
  return [null, toError(e)];
 }
}

export async function getUserOAuthToken(
 userId: string,
 force = false,
): Promise<Result<string>> {
 try {
  const [user, userErr] = await findUserById(userId);
  if (userErr || !user) return [null, userErr];

  if (user.role === "patient") {
   return [
    null,
    APIError.forbidden("Patients use the service account for clinical data"),
   ];
  }

  const site = user.clinicId || OpenEMR.defaultSite;

  const [cached, cacheErr] = await findTokens(userId);
  if (cacheErr) return [null, cacheErr];
  if (
   !force &&
   cached &&
   cached.site === site &&
   Date.now() < cached.expiresAt.getTime()
  ) {
   return [cached.accessToken, null];
  }

  const inflight = exchangesInFlight.get(userId);
  if (inflight) return inflight;

  const promise = exchangeUserToken(user.id, user.email, user.role, site).finally(
   () => {
    exchangesInFlight.delete(userId);
   },
  );
  exchangesInFlight.set(userId, promise);
  return promise;
 } catch (e) {
  return [null, toError(e)];
 }
}

export interface UserOpenEMRTokenStatus {
 expiresAt: Date;
 scope: string | null;
 site: string;
}

export async function refreshUserOpenEMRToken(
 userId: string,
): Promise<Result<UserOpenEMRTokenStatus>> {
 const [token, tokenErr] = await getUserOAuthToken(userId, true);
 if (tokenErr || !token) return [null, tokenErr];

 const [row, rowErr] = await getTokens(userId);
 if (rowErr || !row) return [null, rowErr];

 return [{ expiresAt: row.expiresAt, scope: row.scope, site: row.site }, null];
}
