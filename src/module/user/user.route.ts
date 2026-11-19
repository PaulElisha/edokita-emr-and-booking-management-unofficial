/** @format */
import { authenticate } from "@middleware/authenticate.ts";
import { validate } from "@middleware/validate.ts";
import {
 authUserSchema,
 updateUserSchema,
} from "@module/user/helper.ts";
import UserController from "@module/user/user.controller.ts";
import { Router } from "express";

class UserRouter {
 router: Router;

 constructor() {
  this.router = Router();
  this.initializeRoutes();
 }

 initializeRoutes() {
  this.router.get("/profile", authenticate, validate(authUserSchema, "user"), UserController.profile);
  this.router.put(
   "/update",
   authenticate,
   validate(authUserSchema, "user"),
   validate(updateUserSchema),
   UserController.update,
  );
 }
}

const userRouter = new UserRouter().router;
export default userRouter;
