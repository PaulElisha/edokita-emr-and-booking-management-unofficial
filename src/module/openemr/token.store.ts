/** @format */

import { db } from "@db/db.ts";
import { openemrTokens } from "@db/schema/openemr.ts";
import type { DbClient } from "@db/transaction.ts";
import APIError from "@shared/error/APIError.ts";
import { toError } from "@shared/error/error.ts";
import type { Result } from "@shared/types.ts";
import { eq } from "drizzle-orm";

export interface OpenEMRTokenSet {
 userId: string;
 accessToken: string;
 refreshToken: string | null;
 refreshExpiresAt: Date | null;
 expiresAt: Date;
 scope: string | null;
 subject: string | null;
 updatedAt: Date;
}

export type SaveTokenInput = Omit<OpenEMRTokenSet, "userId" | "updatedAt">;

export async function getTokens(
 userId: string,
): Promise<Result<OpenEMRTokenSet>> {
 try {
  const [row] = await db
   .select()
   .from(openemrTokens)
   .where(eq(openemrTokens.userId, userId))
   .limit(1);
  if (!row) {
   return [
    null,
    APIError.unauthorized(
     "Your OpenEMR account is not connected. Connect it to continue.",
    ),
   ];
  }
  return [row, null];
 } catch (e) {
  return [null, toError(e)];
 }
}

export async function saveTokens(
 userId: string,
 tokens: SaveTokenInput,
 client: DbClient = db,
): Promise<Result<void>> {
 try {
  const values = {
   accessToken: tokens.accessToken,
   refreshToken: tokens.refreshToken,
   refreshExpiresAt: tokens.refreshExpiresAt,
   expiresAt: tokens.expiresAt,
   scope: tokens.scope,
   subject: tokens.subject,
   updatedAt: new Date(),
  };
  await client
   .insert(openemrTokens)
   .values({ userId, ...values })
   .onConflictDoUpdate({ target: openemrTokens.userId, set: values });
  return [undefined, null];
 } catch (e) {
  return [null, toError(e)];
 }
}

export async function clearAccessToken(
 userId: string,
 client: DbClient = db,
): Promise<Result<void>> {
 try {
  await client
   .update(openemrTokens)
   .set({ accessToken: "", expiresAt: new Date() })
   .where(eq(openemrTokens.userId, userId));
  return [undefined, null];
 } catch (e) {
  return [null, toError(e)];
 }
}
