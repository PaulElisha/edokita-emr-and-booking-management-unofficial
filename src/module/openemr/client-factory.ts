/** @format */

import { OpenEMR } from "@/env.ts";
import {
 OpenEMRClient,
 type AccessTokenProvider,
} from "@e-dokita/openemr-client";
import {
 getOpenEMRClient,
 getOpenEMRContext,
 runWithOpenEMR,
} from "@openemr/context.ts";
import * as APIError from "@shared/error/APIError.ts";
import OpenEMRTokenService from "./token.service.ts";

export type OpenEMRActor =
 | { kind: "service"; site?: string }
 | { kind: "staff"; userId: string; site?: string }
 | { kind: "patient"; userId: string; site?: string };

function userTokenProvider(userId: string): AccessTokenProvider {
 return async (force = false) => {
  const [token, err] = await OpenEMRTokenService.getUserOAuthToken(userId, force);
  if (err || !token) {
   throw (
    err ??
    APIError.unauthorized(
     "OpenEMR clinical session expired or unavailable. Please log in again.",
    )
   );
  }
  return token;
 };
}

function serviceTokenProvider(site: string): AccessTokenProvider {
 return (force = false) =>
  OpenEMRTokenService.getServiceAccountToken(site, force);
}

export function createOpenEMRClient(actor: OpenEMRActor): OpenEMRClient {
 const site = actor.site ?? OpenEMR.defaultSite;

 // Patient routes run with the service account because OpenEMR does not
 // support patient-context writes. Staff routes use the connected user token.
 const tokenProvider =
  actor.kind === "staff"
   ? userTokenProvider(actor.userId)
   : serviceTokenProvider(site);

 return new OpenEMRClient({
  baseUrl: OpenEMR.apiBaseForSite(site),
  tokenProvider,
 });
}

// Background/import-anywhere client bound to the default tenant.
export const serviceAccountClient = createOpenEMRClient({
 kind: "service",
 site: OpenEMR.defaultSite,
});

// Re-binds the current tenant context to the service account. Useful for
// helpers that must bypass the logged-in user's token (e.g. directory lookups).
export function runWithServiceAccount<T>(fn: () => T): T {
 const ctx = getOpenEMRContext();
 return runWithOpenEMR(
  { client: createOpenEMRClient({ kind: "service", site: ctx.site }), site: ctx.site },
  fn,
 );
}

// Request-scoped facade: import this anywhere inside a route and it resolves
// the actor bound by the withOpenEMR middleware.
export const openemr = {
 get fhir(): OpenEMRClient["fhir"] {
  return getOpenEMRClient().fhir;
 },
 get standard(): OpenEMRClient["standard"] {
  return getOpenEMRClient().standard;
 },
};
