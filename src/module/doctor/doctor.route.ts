/** @format */
import { authenticate, withOpenEMR } from "@middleware/authenticate.ts";
import roleGuard from "@middleware/role-guard.ts";
import { validate } from "@middleware/validate.ts";
import DoctorController from "@module/doctor/doctor.controller.ts";
import {
 doctorBodySchema,
 doctorListQuerySchema,
} from "@module/doctor/doctor.service.ts";
import { idParamSchema } from "@shared/schemas/params.ts";
import { authUserSchema } from "@module/user/helper.ts";
import { Router } from "express";

class DoctorRouter {
 router: Router;

 constructor() {
  this.router = Router();
  this.initializeRoutes();
 }

 initializeRoutes() {
  this.router.get(
   "/",
   authenticate,
   validate(authUserSchema, "user"),
   withOpenEMR,
   roleGuard("admin", "patient"),
   validate(doctorListQuerySchema, "query"),
   DoctorController.index,
  );
  this.router.get(
   "/patients",
   authenticate,
   validate(authUserSchema, "user"),
   withOpenEMR,
   roleGuard("doctor"),
   DoctorController.myPatients,
  );

  this.router.get(
   "/:id",
   authenticate,
   validate(authUserSchema, "user"),
   withOpenEMR,
   roleGuard("admin", "patient"),
   validate(idParamSchema, "params"),
   DoctorController.show,
  );
  this.router.post(
   "/",
   authenticate,
   validate(authUserSchema, "user"),
   withOpenEMR,
   roleGuard("admin"),
   validate(doctorBodySchema),
   DoctorController.create,
  );
  this.router.put(
   "/:id",
   authenticate,
   validate(authUserSchema, "user"),
   withOpenEMR,
   roleGuard("admin", "doctor"),
   validate(idParamSchema, "params"),
   validate(doctorBodySchema),
   DoctorController.update,
  );
 }
}

const doctorRouter = new DoctorRouter().router;
export default doctorRouter;
