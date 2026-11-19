/** @format */
import { authenticate, withOpenEMR } from "@middleware/authenticate.ts";
import { requirePatientScope } from "@middleware/patient-scope.ts";
import roleGuard from "@middleware/role-guard.ts";
import { validate } from "@middleware/validate.ts";
import PrescriptionController from "@module/prescription/prescription.controller.ts";
import {
 prescriptionBodySchema,
 prescriptionListQuerySchema,
} from "@module/prescription/prescription.service.ts";
import { idParamSchema } from "@shared/schemas/params.ts";
import { z } from "zod";
import { authUserSchema } from "@module/user/helper.ts";
import { Router } from "express";

const deleteQuerySchema = z.object({ patientId: z.string().optional() });

class PrescriptionRouter {
 router: Router;

 constructor() {
  this.router = Router();
  this.initializeRoutes();
 }

 initializeRoutes() {
  this.router.use(authenticate, validate(authUserSchema, "user"), withOpenEMR);

  this.router.get(
   "/",
   roleGuard("admin", "doctor", "patient"),
   validate(prescriptionListQuerySchema, "query"),
   requirePatientScope("query"),
   PrescriptionController.list,
  );
  this.router.get(
   "/:id",
   roleGuard("admin", "doctor"),
   validate(idParamSchema, "params"),
   PrescriptionController.get,
  );
  this.router.post(
   "/",
   roleGuard("admin", "doctor"),
   validate(prescriptionBodySchema),
   PrescriptionController.create,
  );
  this.router.delete(
   "/:id",
   roleGuard("admin", "doctor"),
   validate(idParamSchema, "params"),
   validate(deleteQuerySchema, "query"),
   PrescriptionController.remove,
  );
 }
}

const prescriptionRouter = new PrescriptionRouter().router;
export default prescriptionRouter;
