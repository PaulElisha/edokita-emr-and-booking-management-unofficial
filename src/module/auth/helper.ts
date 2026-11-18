/** @format */

import { db as defaultDb } from "@db/db.ts";
import type { DbClient } from "@db/transaction.ts";
import { passwordResetTokens, refreshTokens } from "@db/schema/auth.ts";
import APIError from "@error/APIError.ts";
import type { Result } from "@shared/types.ts";
import { toError } from "@shared/error/error.ts";
import { signJwt, type JwtPayload } from "@auth/jwt.ts";
import type { PublicUser, User } from "@module/user/helper.ts";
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
  return [null, toError(e)];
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
  return [null, toError(e)];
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
  return [null, toError(e)];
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
  return [null, toError(e)];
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
  return [null, toError(e)];
 }
}
