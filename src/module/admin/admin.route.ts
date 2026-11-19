/** @format */
import { validate } from "@middleware/validate.ts";
import { authenticate, withOpenEMR } from "@middleware/authenticate.ts";
import roleGuard from "@middleware/role-guard.ts";
import AdminController from "@module/admin/admin.controller.ts";
import { authUserSchema } from "@module/user/helper.ts";
import { Router } from "express";

class AdminRouter {
 router: Router;

 constructor() {
  this.router = Router();
  this.initializeRoutes();
 }

 initializeRoutes() {
  this.router.use(authenticate, validate(authUserSchema, "user"), withOpenEMR);

  this.router.get("/stats", roleGuard("admin"), AdminController.stats);
  this.router.get("/users", roleGuard("admin"), AdminController.users);
  this.router.get(
   "/facilities",
   roleGuard("admin"),
   AdminController.facilities,
  );
 }
}

const adminRouter = new AdminRouter().router;
export default adminRouter;
