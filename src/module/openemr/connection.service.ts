/** @format */

import { OpenEMR } from "@/env.ts";
import {
 codeChallenge,
 codeVerifier,
 randomNonce,
 randomState,
} from "@auth/pkce.ts";
import { db } from "@db/db.ts";
import { openemrAuthStates } from "@db/schema/openemr.ts";
import { Transactional } from "@db/transaction.ts";
import { ROLE_SCOPES } from "@openemr-config/user.config.ts";
import {
 findUserById,
 linkOpenEMR,
 type OpenEMRCredentials,
 type OpenEMRLinkUpdate,
 type PublicUser,
} from "@module/user/helper.ts";
import APIError from "@shared/error/APIError.ts";
import { toError } from "@shared/error/error.ts";
import type { Result } from "@shared/types.ts";
import { eq, lt } from "drizzle-orm";
import { z } from "zod";
import {
 buildAuthorizationUrl,
 exchangeCodeForTokens,
 extractIdentityFromIdToken,
 parseOAuthTokenResponse,
 requestPasswordGrantToken,
 type TokenResponse,
} from "./oauth-flow.ts";
import { getTokens, saveTokens } from "./token.store.ts";
import { getUserOAuthToken } from "./token.service.ts";

export const callbackQuerySchema = z.object({
 code: z.string().optional(),
 state: z.string().optional(),
 error: z.string().optional(),
 error_description: z.string().optional(),
});
export type CallbackQuery = z.infer<typeof callbackQuerySchema>;

export interface RefreshResult {
 accessToken: string;
 expiresAt: Date | null;
 scope: string | null;
}

export interface AuthorizeResult {
 redirectUrl: string;
}

interface PendingAuth {
 userId: string;
 verifier: string;
 nonce: string;
 createdAt: number;
}

const PENDING_TTL_MS = 10 * 60 * 1000;

async function savePending(
 state: string,
 pending: PendingAuth,
): Promise<Result<void>> {
 try {
  await db
   .delete(openemrAuthStates)
   .where(
    lt(openemrAuthStates.createdAt, new Date(Date.now() - PENDING_TTL_MS)),
   );

  const values = {
   userId: pending.userId,
   verifier: pending.verifier,
   nonce: pending.nonce,
   createdAt: new Date(pending.createdAt),
  };
  await db
   .insert(openemrAuthStates)
   .values({ state, ...values })
   .onConflictDoUpdate({ target: openemrAuthStates.state, set: values });
  return [undefined, null];
 } catch (e) {
  return [null, toError(e)];
 }
}

async function takePending(state: string): Promise<Result<PendingAuth>> {
 try {
  const [row] = await db
   .delete(openemrAuthStates)
   .where(eq(openemrAuthStates.state, state))
   .returning();
  if (!row) {
   return [null, APIError.badRequest("Invalid or expired authorization state")];
  }
  return [
   {
    userId: row.userId,
    verifier: row.verifier,
    nonce: row.nonce,
    createdAt: row.createdAt.getTime(),
   },
   null,
  ];
 } catch (e) {
  return [null, toError(e)];
 }
}

class OpenEMRConnectionService {
 refreshUserConnection = async (
  userId: string,
 ): Promise<Result<RefreshResult>> => {
  const [accessToken, err] = await getUserOAuthToken(userId, true);
  if (err || !accessToken) return [null, err];
  const [tokens] = await getTokens(userId);
  return [
   {
    accessToken,
    expiresAt: tokens?.expiresAt ?? null,
    scope: tokens?.scope ?? null,
   },
   null,
  ];
 };

 // Flowgram steps 1-2 + pending-state persistence.
 buildAuthorizationRedirectUrl = async (
  userId: string,
 ): Promise<Result<AuthorizeResult>> => {
  const [user, err] = await findUserById(userId);
  if (err || !user) return [null, err];

  const oauthState = randomState();
  const nonce = randomNonce();
  const pkceCodeVerifier = codeVerifier();

  const [, pendingErr] = await savePending(oauthState, {
   userId,
   verifier: pkceCodeVerifier,
   nonce,
   createdAt: Date.now(),
  });
  if (pendingErr) return [null, pendingErr];

  const redirectUrl = buildAuthorizationUrl({
   clientId: OpenEMR.clientId,
   redirectUri: OpenEMR.redirectUri,
   scope: ROLE_SCOPES[user.role],
   state: oauthState,
   nonce,
   codeChallenge: await codeChallenge(pkceCodeVerifier),
  });

  return [{ redirectUrl }, null];
 };

 // Flowgram steps 5-9: exchange the code, persist tokens, link identity.
 processAuthorizationCallback = async (
  authorizationCode: string,
  returnedOauthState: string,
 ): Promise<Result<PublicUser>> => {
  try {
   const [pendingAuth, pendingErr] = await takePending(returnedOauthState);
   if (pendingErr || !pendingAuth) return [null, pendingErr];

   const [user, userErr] = await findUserById(pendingAuth.userId);
   if (userErr || !user) return [null, userErr];

   const [tokenResponse, tokenErr] = await exchangeCodeForTokens(
    authorizationCode,
    pendingAuth.verifier,
    OpenEMR.redirectUri,
   );
   if (tokenErr || !tokenResponse) return [null, tokenErr];

   await this.saveTokensAndLinkOpenEMRUser(user, tokenResponse);
   return [user, null];
  } catch (e) {
   return [null, toError(e)];
  }
 };

 // Service-account-style branch for staff connecting with a password grant.
 connectUserWithPasswordGrant = async (
  userId: string,
  credentials: OpenEMRCredentials,
 ): Promise<Result<void>> => {
  try {
   const [user, userErr] = await findUserById(userId);
   if (userErr || !user) return [null, userErr];

   const [tokenResponse, tokenErr] = await requestPasswordGrantToken({
    username: credentials.username,
    password: credentials.password,
    scope: ROLE_SCOPES[user.role] ?? ROLE_SCOPES.doctor,
   });
   if (tokenErr || !tokenResponse) return [null, tokenErr];

   await this.saveTokensAndLinkOpenEMRUser(user, tokenResponse);
   return [undefined, null];
  } catch (e) {
   return [null, toError(e)];
  }
 };

 @Transactional()
 private async saveTokensAndLinkOpenEMRUser(
  user: PublicUser,
  tokenResponse: TokenResponse,
 ): Promise<void> {
  const [tokens, tokenErr] = parseOAuthTokenResponse(tokenResponse);
  if (tokenErr || !tokens) throw tokenErr;

  const [identityClaims, identityErr] =
   extractIdentityFromIdToken(tokenResponse.id_token);
  if (identityErr || !identityClaims) throw identityErr;

  const link: OpenEMRLinkUpdate = {};
  if (identityClaims.subject) link.subject = identityClaims.subject;
  if (identityClaims.fhirUser) link.fhirUser = identityClaims.fhirUser;

  const [, saveErr] = await saveTokens(user.id, tokens);
  if (saveErr) throw saveErr;

  if (Object.keys(link).length === 0) return;

  const [, linkErr] = await linkOpenEMR(user.id, link);
  if (linkErr) throw linkErr;
 }
}

export default new OpenEMRConnectionService();
