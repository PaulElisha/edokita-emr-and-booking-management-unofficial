/** @format */
import { validate } from "@middleware/validate.ts";
import { authenticate, withOpenEMR } from "@middleware/authenticate.ts";
import OpenEMRController from "@module/openemr/openemr.controller.ts";
import { authUserSchema } from "@module/user/helper.ts";
import { Router } from "express";

class OpenEMRRouter {
 router: Router;

 constructor() {
  this.router = Router();
  this.initializeRoutes();
 }

 initializeRoutes() {
  this.router.post("/refresh", authenticate, validate(authUserSchema, "user"), OpenEMRController.refresh);
  this.router.get("/ping", authenticate, validate(authUserSchema, "user"), withOpenEMR, OpenEMRController.ping);
 }
}

const openemrRouter = new OpenEMRRouter().router;
export default openemrRouter;
