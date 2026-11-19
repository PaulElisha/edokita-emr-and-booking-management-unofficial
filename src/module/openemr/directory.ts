/** @format */

import { getOpenEMRContext } from "@openemr/context.ts";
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

const USER_DIRECTORY_TTL_MS = 60_000;

const userDirectoryExpiry = new Map<string, number>();

function cacheKey(site: string): string {
 return `openemr:user-directory:${site}`;
}

export function listOpenEMRUsers(): Promise<OpenEMRUser[]> {
 const { client, site } = getOpenEMRContext();
 const key = cacheKey(site);
 if (Date.now() >= (userDirectoryExpiry.get(site) ?? 0)) {
  forget(key);
 }
 return remember(key, async () => {
  const users = await client.standard.get<OpenEMRUser>("/api/user");
  userDirectoryExpiry.set(site, Date.now() + USER_DIRECTORY_TTL_MS);
  return users;
 }).catch((e) => {
  userDirectoryExpiry.delete(site);
  forget(key);
  throw e;
 });
}
