/** @format */

import { OpenEMR } from "@/env.ts";
import { Transactional } from "@db/transaction.ts";
import type { Result } from "@shared/types.ts";
import { getTokens } from "./token.store.ts";
import {
 resolveServiceAccountToken,
 resolveUserOAuthToken,
 type UserOpenEMRTokenStatus,
} from "./token.helper.ts";

class OpenEMRTokenService {
 getServiceAccountToken(
  site: string = OpenEMR.defaultSite,
  force = false,
 ): Promise<string> {
  return resolveServiceAccountToken(site, force);
 }

 @Transactional()
 async getUserOAuthToken(
  userId: string,
  force = false,
 ): Promise<Result<string>> {
  return resolveUserOAuthToken(userId, force);
 }

 async refreshUserOpenEMRToken(
  userId: string,
 ): Promise<Result<UserOpenEMRTokenStatus>> {
  const [token, tokenErr] = await this.getUserOAuthToken(userId, true);
  if (tokenErr || !token) return [null, tokenErr];

  const [row, rowErr] = await getTokens(userId);
  if (rowErr || !row) return [null, rowErr];

  return [
   { expiresAt: row.expiresAt, scope: row.scope, site: row.site },
   null,
  ];
 }
}

export default new OpenEMRTokenService();
