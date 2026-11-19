/** @format */

import { authenticate } from "@middleware/authenticate.ts";
import roleGuard from "@middleware/role-guard.ts";
import { validate } from "@middleware/validate.ts";
import EmrAccessController from "@module/emr-access/emr-access.controller.ts";
import {
 emrAccessPatientParamSchema,
 emrAccessRequestParamSchema,
 emrAccessRequestSchema,
 emrAccessReviewSchema,
} from "@module/emr-access/emr-access.service.ts";
import { authUserSchema } from "@module/user/helper.ts";
import { Router } from "express";

class EmrAccessRouter {
 router: Router;

 constructor() {
  this.router = Router();
  this.initializeRoutes();
 }

 initializeRoutes() {
  this.router.post(
   "/:patientId/requests",
   authenticate,
   validate(authUserSchema, "user"),
   roleGuard("doctor"),
   validate(emrAccessPatientParamSchema, "params"),
   validate(emrAccessRequestSchema),
   EmrAccessController.request,
  );
  this.router.get(
   "/requests",
   authenticate,
   validate(authUserSchema, "user"),
   roleGuard("patient"),
   EmrAccessController.list,
  );
  this.router.patch(
   "/requests/:requestId",
   authenticate,
   validate(authUserSchema, "user"),
   roleGuard("patient"),
   validate(emrAccessRequestParamSchema, "params"),
   validate(emrAccessReviewSchema),
   EmrAccessController.review,
  );
 }
}

const emrAccessRouter = new EmrAccessRouter().router;
export default emrAccessRouter;
