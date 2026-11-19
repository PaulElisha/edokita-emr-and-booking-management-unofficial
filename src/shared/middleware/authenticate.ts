/** @format */

import { OpenEMR } from "@/env.ts";
import { createOpenEMRClient } from "@module/openemr/client-factory.ts";
import * as APIError from "@error/APIError.ts";
import AppError from "@error/app-error.ts";
import { verifyJwt } from "@auth/jwt.ts";
import { runWithOpenEMR } from "@openemr/context.ts";
import { findUserById, type AuthUser } from "@module/user/helper.ts";
import { errors as jwtErrors } from "jose";
import type { NextFunction, Request, Response } from "express";

export const authenticate = async (
 req: Request,
 _res: Response,
 next: NextFunction,
) => {
 const header = req.headers.authorization ?? "";
 const [scheme, token] = header.split(" ");
 if (scheme?.toLowerCase() !== "bearer" || !token) {
  return next(APIError.unauthorized());
 }
 try {
  const payload = await verifyJwt(token);
  if (!payload.userId) {
   return next(APIError.unauthorized("Invalid session token"));
  }
  const [user, err] = await findUserById(payload.userId);
  if (err || !user) {
   return next(APIError.unauthorized("Invalid session token"));
  }
  if ((payload.sessionEpoch ?? 0) !== user.sessionEpoch) {
   return next(APIError.unauthorized("Session no longer valid"));
  }
  req.user = { ...payload, ...user } as AuthUser;
  return next();
 } catch (e) {
  if (e instanceof AppError) return next(e);
  if (e instanceof jwtErrors.JWTExpired) {
   return next(APIError.unauthorized("Session expired, please sign in again"));
  }
  return next(APIError.unauthorized("Invalid session token"));
 }
};

export const withOpenEMR = async (
 req: Request,
 _res: Response,
 next: NextFunction,
) => {
 if (!req.user) {
  return next(APIError.unauthorized());
 }
 const site = req.user.clinicId || OpenEMR.defaultSite;
 const actor =
  req.user.role === "patient"
   ? { kind: "patient" as const, userId: req.user.userId, site }
   : req.user.role === "admin" && !req.user.openemr.practitionerId
     ? { kind: "service" as const, site }
     : { kind: "staff" as const, userId: req.user.userId, site };
 const client = createOpenEMRClient(actor);
 return runWithOpenEMR({ client, site }, next);
};
