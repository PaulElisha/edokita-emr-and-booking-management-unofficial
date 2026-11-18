/** @format */

import { OpenEMR } from "@/env.ts";
import {
 OpenEMRClient,
 type AccessTokenProvider,
} from "@e-dokita/openemr-client";
import { getOpenEMRClient } from "@openemr/context.ts";
import APIError from "@shared/error/APIError.ts";
import { getServiceAccountToken, getUserOAuthToken } from "./token.service.ts";

export type OpenEMRActor =
 | { kind: "service" }
 | { kind: "staff"; userId: string }
 | { kind: "patient"; userId: string };

function userTokenProvider(userId: string): AccessTokenProvider {
 return async (force = false) => {
  const [token, err] = await getUserOAuthToken(userId, force);
  if (err || !token) {
   throw (
    err ??
    APIError.unauthorized(
     "OpenEMR session is not available. Reconnect your account.",
    )
   );
  }
  return token;
 };
}

export function createOpenEMRClient(actor: OpenEMRActor): OpenEMRClient {
 // Patient routes run with the service account because OpenEMR does not
 // support patient-context writes. Staff routes use the connected user token.
 const tokenProvider =
  actor.kind === "staff"
   ? userTokenProvider(actor.userId)
   : getServiceAccountToken;

 return new OpenEMRClient({
  baseUrl: OpenEMR.apiBase,
  tokenProvider,
 });
}

// Background/import-anywhere client that does not depend on a request.
export const serviceAccountClient = createOpenEMRClient({ kind: "service" });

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
