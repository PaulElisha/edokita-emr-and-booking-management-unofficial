/** @format */

import { OpenEMR } from "@/env.ts";
import { decodeToken } from "@auth/jwt.ts";
import { forget, remember } from "@epic-web/remember";
import {
 SERVICE_ACCOUNT_SCOPE,
 SERVICE_ACCOUNT_USER_ROLE,
} from "@openemr-config/service-account.config.ts";
import APIError from "@shared/error/APIError.ts";
import { toError } from "@shared/error/error.ts";
import type { Result } from "@shared/types.ts";
import {
 parseOAuthTokenResponse,
 refreshAccessToken,
 requestPasswordGrantToken,
} from "./oauth-flow.ts";
import { getTokens, saveTokens } from "./token.store.ts";

const SERVICE_TOKEN_CACHE_KEY = "openemr:service-account-access-token";
const TOKEN_EXPIRY_SKEW_MS = 60_000;

let serviceTokenExpiresAt = 0;

function seedServiceTokenFromEnvironment(): void {
 forget(SERVICE_TOKEN_CACHE_KEY);
 const token = OpenEMR.accessToken;
 const payload = token ? decodeToken(token) : null;
 const expiresAt =
  typeof payload?.exp === "number" ? payload.exp * 1000 : 0;
 if (token && expiresAt > Date.now() + TOKEN_EXPIRY_SKEW_MS) {
  serviceTokenExpiresAt = expiresAt;
  remember(SERVICE_TOKEN_CACHE_KEY, () => Promise.resolve(token));
 }
}
seedServiceTokenFromEnvironment();

async function requestServiceAccountToken(): Promise<string> {
 const [data, err] = await requestPasswordGrantToken({
  username: OpenEMR.username,
  password: OpenEMR.password,
  scope: SERVICE_ACCOUNT_SCOPE,
  userRole: SERVICE_ACCOUNT_USER_ROLE,
 });
 if (err || !data?.access_token) {
  throw (
   err ??
   APIError.openEmr("OpenEMR did not return a service account access token")
  );
 }
 serviceTokenExpiresAt =
  Date.now() + (data.expires_in ?? 3600) * 1000 - TOKEN_EXPIRY_SKEW_MS;
 return data.access_token;
}

export function getServiceAccountToken(force = false): Promise<string> {
 if (
  force ||
  (serviceTokenExpiresAt !== 0 && Date.now() >= serviceTokenExpiresAt)
 ) {
  forget(SERVICE_TOKEN_CACHE_KEY);
 }
 return remember(SERVICE_TOKEN_CACHE_KEY, requestServiceAccountToken).catch(
  (e) => {
   forget(SERVICE_TOKEN_CACHE_KEY);
   serviceTokenExpiresAt = 0;
   throw e;
  },
 );
}

const refreshesInFlight = new Map<string, Promise<Result<string>>>();

export function refreshUserOAuthToken(
 userId: string,
): Promise<Result<string>> {
 const existing = refreshesInFlight.get(userId);
 if (existing) return existing;

 const promise = requestRefreshedUserToken(userId).finally(() => {
  refreshesInFlight.delete(userId);
 });
 refreshesInFlight.set(userId, promise);
 return promise;
}

async function requestRefreshedUserToken(
 userId: string,
): Promise<Result<string>> {
 try {
  const [tokens, err] = await getTokens(userId);
  if (err || !tokens) return [null, err];

  if (!tokens.refreshToken) {
   return [
    null,
    APIError.unauthorized(
     "OpenEMR session expired. Reconnect your account.",
    ),
   ];
  }
  if (
   tokens.refreshExpiresAt &&
   tokens.refreshExpiresAt.getTime() <= Date.now()
  ) {
   return [
    null,
    APIError.unauthorized(
     "OpenEMR session expired. Reconnect your account.",
    ),
   ];
  }

  const [data, requestErr] = await refreshAccessToken(tokens.refreshToken);
  if (requestErr || !data) {
   return [null, requestErr];
  }

  const [refreshed, parseErr] = parseOAuthTokenResponse(data, tokens);
  if (parseErr || !refreshed) {
   return [null, parseErr];
  }

  const [, saveErr] = await saveTokens(userId, refreshed);
  if (saveErr) return [null, saveErr];
  return [refreshed.accessToken, null];
 } catch (e) {
  return [null, toError(e)];
 }
}

export async function getUserOAuthToken(
 userId: string,
 force = false,
): Promise<Result<string>> {
 try {
  const [tokens, err] = await getTokens(userId);
  if (err || !tokens) {
   return [null, err];
  }

  if (!force && Date.now() < tokens.expiresAt.getTime()) {
   return [tokens.accessToken, null];
  }

  return await refreshUserOAuthToken(userId);
 } catch (e) {
  return [null, toError(e)];
 }
}
