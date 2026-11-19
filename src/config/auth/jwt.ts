/** @format */

import { Env } from "@/env.ts";
import type { UserRole } from "@db/schema/role.ts";
import { createPublicKey, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
 SignJWT,
 jwtVerify,
 importPKCS8,
 importSPKI,
 exportJWK,
 type JWK,
 type JWTPayload,
 type JWTVerifyOptions,
} from "jose";

const ACCESS_TOKEN_TTL = "15m";
const EMR_ASSERTION_TTL = "60s";

export const JWT_ALG = "RS256";
/**
 * OpenEMR's SMART Backend Services client-assertion validator only accepts
 * RS384 (see RsaSha384Signer), so the client assertion must not use JWT_ALG.
 */
export const CLIENT_ASSERTION_ALG = "RS384";
export const JWT_KID = "edokita-api-key-1";
export const JWT_ISSUER = "e-dokita";
export const JWT_AUDIENCE = "e-dokita-api";
export const OPENEMR_BROKER_AUDIENCE = "openemr-oidc-broker";

export interface JwtPayload extends JWTPayload {
 userId: string;
 role: UserRole;
 email: string;
 sessionEpoch?: number;
}

export interface OpenEMRAssertionInput {
 userId: string;
 email: string;
 role: UserRole;
 site: string;
}

const JwtVerifyOptions: JWTVerifyOptions = {
 issuer: JWT_ISSUER,
 audience: JWT_AUDIENCE,
};

function readPem(value: string | undefined, file: string): string | null {
 if (value && value.trim().length > 0) return value.replace(/\\n/g, "\n");
 const filePath = path.join(process.cwd(), file);
 return fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : null;
}

const privateKeys = new Map<string, Promise<CryptoKey>>();
let publicKeyPromise: Promise<CryptoKey> | null = null;

function loadPrivateKey(alg: string = JWT_ALG): Promise<CryptoKey> {
 const cached = privateKeys.get(alg);
 if (cached) return cached;

 const promise = (async () => {
  const pem = readPem(Env.APP_JWT_PRIVATE_KEY, "private-key.pem");
  if (!pem) {
   throw new Error(
    "Missing JWT private key: set APP_JWT_PRIVATE_KEY or add private-key.pem",
   );
  }
  return importPKCS8(pem, alg);
 })().catch((e) => {
  privateKeys.delete(alg);
  throw e;
 });

 privateKeys.set(alg, promise);
 return promise;
}

function loadPublicKey(): Promise<CryptoKey> {
 if (!publicKeyPromise) {
  publicKeyPromise = (async () => {
   const pem = readPem(Env.APP_JWT_PUBLIC_KEY, "public-key.pem");
   if (pem) return importSPKI(pem, JWT_ALG);
   const privatePem = readPem(Env.APP_JWT_PRIVATE_KEY, "private-key.pem");
   if (!privatePem) {
    throw new Error(
     "Missing JWT public key: set APP_JWT_PUBLIC_KEY, add public-key.pem, or provide a private key",
    );
   }
   const derived = createPublicKey(privatePem)
    .export({ type: "spki", format: "pem" })
    .toString();
   return importSPKI(derived, JWT_ALG);
  })();
 }
 return publicKeyPromise;
}

export const signJwt = async (payload: JwtPayload): Promise<string> => {
 return new SignJWT({
  userId: payload.userId,
  role: payload.role,
  email: payload.email,
  sessionEpoch: payload.sessionEpoch ?? 0,
 })
  .setProtectedHeader({ alg: JWT_ALG, kid: JWT_KID })
  .setSubject(payload.userId)
  .setIssuer(JWT_ISSUER)
  .setAudience(JWT_AUDIENCE)
  .setIssuedAt()
  .setExpirationTime(ACCESS_TOKEN_TTL)
  .sign(await loadPrivateKey());
};

export async function verifyJwt(token: string): Promise<JwtPayload> {
 const { payload } = await jwtVerify(
  token,
  await loadPublicKey(),
  JwtVerifyOptions,
 );
 return payload as JwtPayload;
}

/**
 * Mints a short-lived RS256 assertion that the backend trades for an
 * OpenEMR-scoped access token at the /oidc-broker/token-exchange endpoint.
 */
export const signOpenEMRAssertion = async (
 input: OpenEMRAssertionInput,
): Promise<string> => {
 return new SignJWT({
  email: input.email,
  role: input.role,
  site: input.site,
 })
  .setProtectedHeader({ alg: JWT_ALG, kid: JWT_KID })
  .setSubject(input.userId)
  .setIssuer(JWT_ISSUER)
  .setAudience(OPENEMR_BROKER_AUDIENCE)
  .setIssuedAt()
  .setExpirationTime(EMR_ASSERTION_TTL)
  .sign(await loadPrivateKey());
};

/**
 * RFC 7523 client assertion used for OpenEMR's `private_key_jwt`
 * client_credentials grant (OpenEMR does not accept a shared client secret).
 */
export const signOpenEMRClientAssertion = async (
 audience: string,
): Promise<string> => {
 return new SignJWT({})
  .setProtectedHeader({ alg: CLIENT_ASSERTION_ALG, kid: JWT_KID })
  .setIssuer(Env.OPENEMR_CLIENT_ID)
  .setSubject(Env.OPENEMR_CLIENT_ID)
  .setAudience(audience)
  .setJti(randomUUID())
  .setIssuedAt()
  .setExpirationTime(EMR_ASSERTION_TTL)
  .sign(await loadPrivateKey(CLIENT_ASSERTION_ALG));
};

/** Standard RFC 7517 JWKS document so OpenEMR can verify our assertions. */
export const getPublicJwks = async (): Promise<{ keys: JWK[] }> => {
 const jwk = await exportJWK(await loadPublicKey());
 delete jwk.alg;
 return {
  keys: [{ ...jwk, kid: JWT_KID, use: "sig" }],
 };
};
