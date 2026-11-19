/** @format */

import asyncHandler from "@shared/util/async-handler.ts";
import { openemr } from "@module/openemr/client-factory.ts";
import OpenEMRTokenService from "@module/openemr/token.service.ts";
import { requireUserId } from "@module/auth/helper.ts";
import type { AuthRequest } from "@shared/http.ts";
import type { Response } from "express";

class OpenEMRController {
 refresh = asyncHandler(async (req: AuthRequest, res: Response) => {
  const [data, err] = await OpenEMRTokenService.refreshUserOpenEMRToken(requireUserId(req));
  if (err) throw err;
  res.json({ success: true, data });
 });

 ping = asyncHandler(async (_req: AuthRequest, res: Response) => {
  const data = await openemr.standard.get("/api/version");
  res.json({ success: true, data });
 });
}

export default new OpenEMRController();
