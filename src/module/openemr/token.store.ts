/** @format */

import { db } from "@db/db.ts";
import { openemrTokens } from "@db/schema/openemr.ts";
import type { DbClient } from "@db/transaction.ts";
import * as APIError from "@shared/error/APIError.ts";
import asError from "@shared/error/as-error.ts";
import type { Result } from "@shared/types.ts";
import { eq } from "drizzle-orm";

export interface OpenEMRTokenSet {
 userId: string;
 accessToken: string;
 expiresAt: Date;
 scope: string | null;
 site: string;
 updatedAt: Date;
}

export type SaveTokenInput = Omit<OpenEMRTokenSet, "userId" | "updatedAt">;

export async function findTokens(
 userId: string,
): Promise<Result<OpenEMRTokenSet | null>> {
 try {
  const [row] = await db
   .select()
   .from(openemrTokens)
   .where(eq(openemrTokens.userId, userId))
   .limit(1);
  return [row ?? null, null];
 } catch (e) {
  return [null, asError(e)];
 }
}

export async function getTokens(
 userId: string,
): Promise<Result<OpenEMRTokenSet>> {
 const [row, err] = await findTokens(userId);
 if (err) return [null, err];
 if (!row) {
  return [
   null,
   APIError.unauthorized(
    "OpenEMR session is not available. Please log in again.",
   ),
  ];
 }
 return [row, null];
}

export async function saveTokens(
 userId: string,
 tokens: SaveTokenInput,
 client: DbClient = db,
): Promise<Result<void>> {
 try {
  const values = {
   accessToken: tokens.accessToken,
   expiresAt: tokens.expiresAt,
   scope: tokens.scope,
   site: tokens.site,
   updatedAt: new Date(),
  };
  await client
   .insert(openemrTokens)
   .values({ userId, ...values })
   .onConflictDoUpdate({ target: openemrTokens.userId, set: values });
  return [undefined, null];
 } catch (e) {
  return [null, asError(e)];
 }
}

export async function clearAccessToken(
 userId: string,
 client: DbClient = db,
): Promise<Result<void>> {
 try {
  await client.delete(openemrTokens).where(eq(openemrTokens.userId, userId));
  return [undefined, null];
 } catch (e) {
  return [null, asError(e)];
 }
}
