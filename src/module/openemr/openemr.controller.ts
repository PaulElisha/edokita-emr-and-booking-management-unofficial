import { Env } from "@/env.ts";
import APIError from "@error/APIError.ts";
import AsyncHandler from "@middleware/async-handler.ts";
import type { AuthRequest, OpenEMRRequest } from "@shared/http.ts";
import { requireUserId } from "@module/auth/helper.ts";
import OpenEMRConnectionService, {
 type CallbackQuery,
} from "@module/openemr/connection.service.ts";
import type { Request, Response } from "express";

class OpenEMRController {
 authorize = AsyncHandler(async (req: AuthRequest, res: Response) => {
  const [data, err] = await OpenEMRConnectionService.buildAuthorizationRedirectUrl(
   requireUserId(req),
  );
  if (err) throw err;
  res.json({ success: true, data });
 });

 refresh = AsyncHandler(async (req: AuthRequest, res: Response) => {
  const [data, err] = await OpenEMRConnectionService.refreshUserConnection(
   requireUserId(req),
  );
  if (err) throw err;
  res.json({ success: true, data });
 });

 ping = AsyncHandler(async (req: OpenEMRRequest, res: Response) => {
  const data = await req.openemr.standard.get("/api/version");
  res.json({ success: true, data });
 });

 handleCallback = async (
  req: Request<unknown, unknown, unknown, CallbackQuery>,
  res: Response,
 ) => {
  const code = req.query.code ?? "";
  const state = req.query.state ?? "";
  const error = req.query.error
   ? (req.query.error_description ?? req.query.error)
   : "";
  try {
   if (error) throw APIError.badRequest(error);
   if (!code || !state) throw APIError.badRequest("Missing code or state");
   const [, err] =
    await OpenEMRConnectionService.processAuthorizationCallback(code, state);
   if (err) throw err;
   res.redirect(`${Env.FRONTEND_URL}/auth/callback?connected=1`);
  } catch (e) {
   const message = e instanceof Error ? e.message : "authorization_failed";
   res.redirect(
    `${Env.FRONTEND_URL}/auth/callback?error=${encodeURIComponent(message)}`,
   );
  }
 };
}

export default new OpenEMRController();
