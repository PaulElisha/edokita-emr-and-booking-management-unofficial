/** @format */

import { getOpenEMRClient } from "@openemr/context.ts";
import type { Result } from "@shared/types.ts";
import { toError } from "@shared/error/error.ts";
import APIError from "@error/APIError.ts";
import { forget, remember } from "@epic-web/remember";

export interface OpenEMRUser {
 id?: number | string;
 uuid?: string;
 username?: string;
 email?: string;
 fname?: string;
 lname?: string;
 specialty?: string | null;
 npi?: string | null;
}

const USER_DIRECTORY_CACHE_KEY = "openemr:user-directory";
const USER_DIRECTORY_TTL_MS = 60_000;

let userDirectoryExpiresAt = 0;

export function listOpenEMRUsers(): Promise<OpenEMRUser[]> {
 const client = getOpenEMRClient();
 if (Date.now() >= userDirectoryExpiresAt) {
  forget(USER_DIRECTORY_CACHE_KEY);
 }
 return remember(USER_DIRECTORY_CACHE_KEY, async () => {
  const users = await client.standard.get<OpenEMRUser>("/api/user");
  userDirectoryExpiresAt = Date.now() + USER_DIRECTORY_TTL_MS;
  return users;
 }).catch((e) => {
  userDirectoryExpiresAt = 0;
  forget(USER_DIRECTORY_CACHE_KEY);
  throw e;
 });
}

export async function resolveAccountByEmail(
 email: string,
): Promise<Result<{ id: number; uuid: string }>> {
 try {
  const target = email.toLowerCase();
  const users = await listOpenEMRUsers();
  const found = users.find(
   (u) => (u.email ?? "").toLowerCase() === target && u.uuid,
  );
  if (!found?.uuid) {
   return [
    null,
    APIError.openEmr(`OpenEMR user not found after creation: ${email}`),
   ];
  }
  return [{ id: Number(found.id), uuid: found.uuid }, null];
 } catch (e) {
  return [null, toError(e, "resolveAccountByEmail")];
 }
}
