/** @format */

import { OpenEMR } from "@/env.ts";
import { decodeToken } from "@auth/jwt.ts";
import {
 OpenEMRAppClient,
 OpenEMRAuthorizationServer,
 OpenEMROAuthOptions,
 getOpenEMRClientAuth,
} from "@openemr-config/oauth.config.ts";
import {
 ResponseBodyError,
 genericTokenEndpointRequest,
 processGenericTokenEndpointResponse,
} from "oauth4webapi";
import APIError from "@shared/error/APIError.ts";
import { toError } from "@shared/error/error.ts";
import type { Result } from "@shared/types.ts";
import type { HttpStatusCodeType } from "@enum/http.ts";
import type { SaveTokenInput } from "./token.store.ts";

export interface TokenResponse {
 access_token?: string;
 refresh_token?: string;
 refresh_token_expires_in?: number;
 id_token?: string;
 expires_in?: number;
 scope?: string;
 error?: string;
 error_description?: string;
}

const TOKEN_EXPIRY_SKEW_MS = 30_000;
const OPENEMR_REFRESH_TTL_MS = 90 * 24 * 60 * 60 * 1000;

export async function requestOAuthToken(
 body: URLSearchParams,
): Promise<Result<TokenResponse>> {
 try {
  const grantType = body.get("grant_type") ?? "";
  const params = new URLSearchParams(body);
  params.delete("grant_type");
  params.delete("client_id");
  params.delete("client_secret");

  const response = await genericTokenEndpointRequest(
   OpenEMRAuthorizationServer,
   OpenEMRAppClient,
   getOpenEMRClientAuth(),
   grantType,
   params,
   OpenEMROAuthOptions,
  );
  const data = await processGenericTokenEndpointResponse(
   OpenEMRAuthorizationServer,
   OpenEMRAppClient,
   response,
  );

  return [
   {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    refresh_token_expires_in: data.refresh_token_expires_in as
     | number
     | undefined,
    id_token: data.id_token,
    expires_in: data.expires_in,
    scope: data.scope,
   },
   null,
  ];
 } catch (e) {
  if (e instanceof ResponseBodyError) {
   return [
    null,
    APIError.openEmr(
     `OpenEMR token request failed: ${e.error_description || e.error}`,
     e.status as HttpStatusCodeType,
    ),
   ];
  }
  return [null, toError(e)];
 }
}

// Flowgram steps 1-2: build the redirect URL the browser is sent to.
export function buildAuthorizationUrl(params: {
 clientId: string;
 redirectUri: string;
 scope: string;
 state: string;
 nonce: string;
 codeChallenge: string;
}): string {
 const search = new URLSearchParams({
  response_type: "code",
  client_id: params.clientId,
  redirect_uri: params.redirectUri,
  scope: params.scope,
  state: params.state,
  nonce: params.nonce,
  code_challenge: params.codeChallenge,
  code_challenge_method: "S256",
 });
 return `${OpenEMR.authorizeUrl}?${search.toString()}`;
}

// Flowgram step 5-6: exchange the authorization code for tokens.
export function exchangeCodeForTokens(
 authorizationCode: string,
 pkceCodeVerifier: string,
 redirectUri: string,
): Promise<Result<TokenResponse>> {
 return requestOAuthToken(
  new URLSearchParams({
   grant_type: "authorization_code",
   code: authorizationCode,
   redirect_uri: redirectUri,
   code_verifier: pkceCodeVerifier,
  }),
 );
}

// Used by the token service when a user's access token expires.
export function refreshAccessToken(
 refreshToken: string,
): Promise<Result<TokenResponse>> {
 return requestOAuthToken(
  new URLSearchParams({
   grant_type: "refresh_token",
   refresh_token: refreshToken,
  }),
 );
}

// Service account branch: skips the redirect and posts credentials directly.
export function requestPasswordGrantToken(params: {
 username: string;
 password: string;
 scope: string;
 userRole?: string;
}): Promise<Result<TokenResponse>> {
 return requestOAuthToken(
  new URLSearchParams({
   grant_type: "password",
   username: params.username,
   password: params.password,
   user_role: params.userRole ?? "users",
   scope: params.scope,
  }),
 );
}

export interface IdTokenClaims {
 subject: string | null;
 fhirUser: string | null;
}

// Flowgram step 7: read who OpenEMR says just authenticated.
export function extractIdentityFromIdToken(
 idToken?: string,
): Result<IdTokenClaims> {
 const json = decodeToken(idToken ?? "");
 return [
  {
   subject: typeof json?.sub === "string" ? json.sub : null,
   fhirUser: typeof json?.fhirUser === "string" ? json.fhirUser : null,
  },
  null,
 ];
}

function cleanScope(scope: string | null | undefined): string | null {
 if (!scope) return null;
 const cleaned = scope
  .split(/\s+/)
  .filter((s) => s && s !== "nonce" && !s.startsWith("site:"))
  .join(" ");
 return cleaned.length > 0 ? cleaned : null;
}

function refreshTtlMs(expiresIn?: number): number {
 return expiresIn && expiresIn > 0 ? expiresIn * 1000 : OPENEMR_REFRESH_TTL_MS;
}

// Turns the token endpoint response into the row stored in openemr_tokens.
export function parseOAuthTokenResponse(
 data: TokenResponse,
 previous?: Pick<SaveTokenInput, "refreshToken" | "refreshExpiresAt">,
): Result<SaveTokenInput> {
 const [claims, err] = extractIdentityFromIdToken(data.id_token);
 if (err || !claims) {
  return [null, err];
 }

 const ttlMs = (data.expires_in ?? 3600) * 1000;
 const rotated = typeof data.refresh_token === "string";
 const refreshToken = data.refresh_token ?? previous?.refreshToken ?? null;
 const refreshExpiresAt = !refreshToken
  ? null
  : rotated
    ? new Date(Date.now() + refreshTtlMs(data.refresh_token_expires_in))
    : (previous?.refreshExpiresAt ?? new Date(Date.now() + refreshTtlMs()));

 return [
  {
   accessToken: data.access_token as string,
   refreshToken,
   refreshExpiresAt,
   expiresAt: new Date(Date.now() + ttlMs - TOKEN_EXPIRY_SKEW_MS),
   scope: cleanScope(data.scope),
   subject: claims.subject,
  },
  null,
 ];
}
