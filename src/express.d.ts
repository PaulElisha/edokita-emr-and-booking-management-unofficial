/** @format */

import type { AuthUser } from "@shared/http.ts";

declare global {
 namespace Express {
  interface Request {
   user?: AuthUser;
   patientId?: string;
  }
 }
}
