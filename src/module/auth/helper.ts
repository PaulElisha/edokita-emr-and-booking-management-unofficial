/** @format */

import { db as defaultDb } from "@db/db.ts";
import type { DbClient } from "@db/transaction.ts";
import { passwordResetTokens, refreshTokens } from "@db/schema/auth.ts";
import * as APIError from "@error/APIError.ts";
import type { Result } from "@shared/types.ts";
import asError from "@shared/error/as-error.ts";
import { signJwt, type JwtPayload } from "@auth/jwt.ts";
import {
 bumpSessionEpoch,
 createUser,
 updatePasswordHash,
 type OpenEMRProvision,
 type PublicUser,
 type User,
} from "@module/user/helper.ts";
import type { RegisterInput } from "@module/auth/auth.service.ts";
import { clearAccessToken } from "@module/openemr/token.store.ts";
import OpenEMRTokenService from "@module/openemr/token.service.ts";
import logger from "@app/logger.ts";
import { and, eq, isNull } from "drizzle-orm";
import { isBefore, subDays } from "date-fns";
import { createHash } from "node:crypto";
import { generateRandomState } from "oauth4webapi";

const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const RESET_TTL_MS = 60 * 60 * 1000;

const IDLE_WINDOW_DAYS = 3;

export interface AuthResult {
 user: PublicUser;
 token: string;
 refreshToken: string;
}

export function requireUserId(req: { user: JwtPayload }): string {
 return req.user.userId;
}

interface IssuedRefreshToken {
 token: string;
 expiresAt: Date;
}

function generateToken(): string {
 return generateRandomState();
}

function hashToken(raw: string): string {
 return createHash("sha256").update(raw).digest("hex");
}

export async function issueSession(
 user: PublicUser | User,
 db: DbClient = defaultDb,
): Promise<Result<AuthResult>> {
 const token = await signJwt({
  userId: user.id,
  role: user.role,
  email: user.email,
  sessionEpoch: user.sessionEpoch,
 });
 const [issued, err] = await issueRefreshToken(user.id, db);
 if (err || !issued) return [null, err];
 const { passwordHash: _passwordHash, ...publicUser } = user as User;
 return [{ user: publicUser, token, refreshToken: issued.token }, null];
}

async function issueRefreshToken(
 userId: string,
 db: DbClient = defaultDb,
): Promise<Result<IssuedRefreshToken>> {
 try {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + REFRESH_TTL_MS);
  await db.insert(refreshTokens).values({
   userId,
   tokenHash: hashToken(token),
   revoked: false,
   expiresAt,
  });
  return [{ token, expiresAt }, null];
 } catch (e) {
  return [null, asError(e)];
 }
}

export interface VerifiedRefreshToken {
 userId: string;
 createdAt: Date;
}

export async function verifyRefreshToken(
 raw: string,
): Promise<Result<VerifiedRefreshToken>> {
 try {
  const [row] = await defaultDb
   .select()
   .from(refreshTokens)
   .where(
    and(
     eq(refreshTokens.tokenHash, hashToken(raw)),
     eq(refreshTokens.revoked, false),
    ),
   )
   .limit(1);
  if (!row) return [null, APIError.unauthorized("Invalid refresh token")];
  if (row.expiresAt.getTime() < Date.now()) {
   return [null, APIError.unauthorized("Refresh token expired")];
  }
  return [{ userId: row.userId, createdAt: row.createdAt }, null];
 } catch (e) {
  return [null, asError(e)];
 }
}

export function isIdle(lastActivity: Date): boolean {
 return isBefore(lastActivity, subDays(new Date(), IDLE_WINDOW_DAYS));
}

export async function revokeUserRefreshTokens(
 userId: string,
 db: DbClient = defaultDb,
): Promise<Result<void>> {
 try {
  await db
   .update(refreshTokens)
   .set({ revoked: true, revokedAt: new Date() })
   .where(
    and(eq(refreshTokens.userId, userId), eq(refreshTokens.revoked, false)),
   );
  return [undefined, null];
 } catch (e) {
  return [null, asError(e)];
 }
}

export async function issuePasswordResetToken(
 userId: string,
): Promise<Result<string>> {
 try {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + RESET_TTL_MS);
  await defaultDb
   .insert(passwordResetTokens)
   .values({ userId, tokenHash: hashToken(token), expiresAt });
  return [token, null];
 } catch (e) {
  return [null, asError(e)];
 }
}

export async function consumePasswordResetToken(
 raw: string,
 db: DbClient = defaultDb,
): Promise<Result<string>> {
 try {
  const [row] = await db
   .select()
   .from(passwordResetTokens)
   .where(
    and(
     eq(passwordResetTokens.tokenHash, hashToken(raw)),
     isNull(passwordResetTokens.usedAt),
    ),
   )
   .limit(1);
  if (!row)
   return [null, APIError.badRequest("Invalid or expired reset token")];
  if (row.expiresAt.getTime() < Date.now()) {
   return [null, APIError.badRequest("Invalid or expired reset token")];
  }
  await db
   .update(passwordResetTokens)
   .set({ usedAt: new Date() })
   .where(eq(passwordResetTokens.id, row.id));
  return [row.userId, null];
 } catch (e) {
  return [null, asError(e)];
 }
}

export async function createRegisteredUser(
 input: RegisterInput,
 link: OpenEMRProvision,
 passwordHash: string,
): Promise<AuthResult> {
 const [user, err] = await createUser({
  email: input.email,
  passwordHash,
  role: input.role,
  firstName: input.firstName,
  lastName: input.lastName,
  clinicId: input.clinicId,
  openemr: link,
 });
 if (err || !user) {
  throw err ?? APIError.internalServer("Failed to create user");
 }
 const [issued, authErr] = await issueSession(user);
 if (authErr || !issued) {
  throw authErr ?? APIError.internalServer("Failed to issue session");
 }
 return issued;
}

export async function rotateSession(user: PublicUser): Promise<AuthResult> {
 const [, rerr] = await revokeUserRefreshTokens(user.id);
 if (rerr) throw rerr;
 const [session, ierr] = await issueSession(user);
 if (ierr || !session) {
  throw ierr ?? APIError.internalServer("Failed to issue session");
 }
 return session;
}

export async function persistPasswordChange(
 userId: string,
 hash: string,
): Promise<void> {
 const [, uerr] = await updatePasswordHash(userId, hash);
 if (uerr) throw uerr;
 await invalidateAllSessions(userId);
}

export async function persistPasswordReset(
 token: string,
 hash: string,
): Promise<void> {
 const [userId, err] = await consumePasswordResetToken(token);
 if (err || !userId) {
  throw err ?? APIError.badRequest("Invalid or expired reset token");
 }
 const [, uerr] = await updatePasswordHash(userId, hash);
 if (uerr) throw uerr;
 await invalidateAllSessions(userId);
}

export async function revokeSession(userId: string): Promise<void> {
 await invalidateAllSessions(userId);
}

export async function invalidateAllSessions(userId: string): Promise<void> {
 const [, rerr] = await revokeUserRefreshTokens(userId);
 if (rerr) throw rerr;
 const [, eerr] = await bumpSessionEpoch(userId);
 if (eerr) throw eerr;
 const [, cerr] = await clearAccessToken(userId);
 if (cerr) throw cerr;
}

export async function autoConnectOpenEMR(user: PublicUser): Promise<void> {
 if (user.role === "patient") return;
 try {
  const [, err] = await OpenEMRTokenService.getUserOAuthToken(user.id);
  if (err) {
   logger.warn(
    `OpenEMR token exchange failed for ${user.id}: ${err.message}`,
   );
  }
 } catch (e) {
  logger.warn(
   `OpenEMR auto-connect error for ${user.id}: ${asError(e).message}`,
  );
 }
}
