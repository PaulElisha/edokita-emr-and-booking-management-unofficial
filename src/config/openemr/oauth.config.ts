/** @format */

import { OpenEMR } from "@/env.ts";
import {
 allowInsecureRequests,
 ClientSecretPost,
 type AuthorizationServer,
 type Client,
} from "oauth4webapi";

export const OpenEMRAuthorizationServer: AuthorizationServer = {
 issuer: OpenEMR.issuer,
 token_endpoint: OpenEMR.oauthUrl,
};

export const OpenEMRAppClient: Client = {
 client_id: OpenEMR.clientId,
 client_secret: OpenEMR.clientSecret,
};

export const OpenEMROAuthOptions = {
 [allowInsecureRequests]: OpenEMR.url.startsWith("http:"),
};

export function getOpenEMRClientAuth(): ReturnType<typeof ClientSecretPost> {
 if (!OpenEMR.clientSecret) {
  throw new Error(
   "OPENEMR_CLIENT_SECRET is not set; configure it to enable OpenEMR OAuth2",
  );
 }
 return ClientSecretPost(OpenEMR.clientSecret);
}
