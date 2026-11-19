/** @format */

import * as APIError from "@error/APIError.ts";
import type { NextFunction, Request, Response } from "express";

type PatientScopeSource = "body" | "query" | "params";

export const requirePatientScope =
 (source: PatientScopeSource = "body") =>
 (req: Request, _res: Response, next: NextFunction): void => {
  if (!req.user) {
   return next(APIError.unauthorized());
  }

  const input = req[source] as { patientId?: unknown } | undefined;
  const requestedId =
   typeof input?.patientId === "string" && input.patientId.length > 0
    ? input.patientId
    : undefined;

  // Patients are strictly locked to their own linked OpenEMR patient id.
  if (req.user.role === "patient") {
   const ownPatientId = req.user.openemr.patientId;
   if (!ownPatientId) {
    return next(
     APIError.forbidden("Your patient clinical profile is not linked"),
    );
   }
   if (requestedId && requestedId !== ownPatientId) {
    return next(
     APIError.forbidden("You are not authorized to access this patient"),
    );
   }
   req.patientId = ownPatientId;
   return next();
  }

  if (!requestedId) {
   return next(APIError.badRequest("patientId is required"));
  }

  req.patientId = requestedId;
  next();
 };
