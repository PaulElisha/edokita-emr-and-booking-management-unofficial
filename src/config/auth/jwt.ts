/** @format */

import type { UserRole } from "@db/schema/role.ts";
import fs from "node:fs";
import path from "node:path";
import {
 SignJWT,
 jwtVerify,
 decodeJwt,
 importPKCS8,
 importSPKI,
 JWTPayload,
 JWTVerifyOptions,
} from "jose";

const ACCESS_TOKEN_TTL = "15m";

export interface JwtPayload extends JWTPayload {
 userId: string;
 role: UserRole;
 email: string;
 sessionEpoch?: number;
}

interface Options {
 ALG: string;
 KID: string;
 ISSUER: string;
 AUDIENCE: string;
}

const JwtOptions: Options = {
 ALG: "RS256",
 KID: "edokita-api-key-1",
 ISSUER: "e-dokita",
 AUDIENCE: "e-dokita-api",
};

const JwtVerifyOptions: JWTVerifyOptions = {
 issuer: JwtOptions.ISSUER,
 audience: JwtOptions.AUDIENCE,
};

const extractKey = (targetFile: string): string => {
 const filePath = path.join(process.cwd(), targetFile);
 const value = fs.readFileSync(filePath, "utf8");
 return value.replace(/\\n/g, "\n");
};

const getPrivateKey = (): ReturnType<typeof importPKCS8> => {
 return importPKCS8(extractKey("private-key.pem"), JwtOptions.ALG);
};

const getPublicKey = (): ReturnType<typeof importSPKI> => {
 return importSPKI(extractKey("public-key.pem"), JwtOptions.ALG);
};

export const signJwt = async (payload: JwtPayload): Promise<string> => {
 return new SignJWT({
  userId: payload.userId,
  role: payload.role,
  email: payload.email,
  sessionEpoch: payload.sessionEpoch ?? 0,
 })
  .setProtectedHeader({
   alg: JwtOptions.ALG,
   kid: JwtOptions.KID,
  })
  .setSubject(payload.userId)
  .setIssuer(JwtOptions.ISSUER)
  .setAudience(JwtOptions.AUDIENCE)
  .setIssuedAt()
  .setExpirationTime(ACCESS_TOKEN_TTL)
  .sign(await getPrivateKey());
};

export async function verifyJwt(token: string): Promise<JwtPayload> {
 const { payload } = await jwtVerify(
  token,
  await getPublicKey(),
  JwtVerifyOptions,
 );
 return payload as JwtPayload;
}

export const decodeToken = (token: string): JwtPayload => {
 return decodeJwt(token) as JwtPayload;
};
